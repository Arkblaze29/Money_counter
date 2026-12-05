// Browser tests for front-end behaviour that `npm test` can't reach:
// confirmation dialogs, double clicks, user switching and error display.
const { test, expect } = require("@playwright/test");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function resetData(request) {
  const users = await (await request.get("/api/users")).json();
  for (const user of users) await request.delete(`/api/users/${user.id}`);
}

async function addUser(request, name) {
  return (await request.post("/api/users", { data: { name } })).json();
}

async function addCount(request, userId, label, counts) {
  return (await request.post(`/api/users/${userId}/sessions`, { data: { label, counts } })).json();
}

// Opens the app with the given user selected.
async function openAs(page, user) {
  await page.addInitScript((id) => localStorage.setItem("money-counter:last-user", id), user.id);
  await page.goto("/");
  await expect(page.locator("#user-select")).toHaveValue(user.id);
}

test.beforeEach(async ({ request }) => {
  await resetData(request);
});

test("deleting a count: Cancel and Escape keep it, the red button removes it", async ({
  page,
  request,
}) => {
  const alice = await addUser(request, "Alice");
  await addCount(request, alice.id, "Till close", { 5000: 2 });
  await openAs(page, alice);

  const items = page.locator(".history-item");
  const dialog = page.locator("#confirm-dialog");
  const deleteButton = items.first().getByRole("button", { name: "Delete" });
  await expect(items).toHaveCount(1);

  await deleteButton.click();
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('"Till close" ($100.00) will be removed');
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(items).toHaveCount(1);

  await deleteButton.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(items).toHaveCount(1);

  await deleteButton.click();
  await dialog.getByRole("button", { name: "Delete count" }).click();
  await expect(items).toHaveCount(0);
  await expect(page.locator("#status")).toHaveText('Deleted "Till close".');
});

test("double-clicking Delete user sends one delete and locks the user list", async ({
  page,
  request,
}) => {
  const alice = await addUser(request, "Alice");
  await addUser(request, "Bob");
  await addCount(request, alice.id, "Float", { 1000: 1 });
  await openAs(page, alice);

  // Slow down the saved-count check so the second click lands during it.
  await page.route("**/api/users/*/sessions", async (route) => {
    await sleep(500);
    await route.continue();
  });
  const deletes = [];
  page.on("request", (req) => {
    if (req.method() === "DELETE") deletes.push(req.url());
  });

  await page.locator("#delete-user-btn").dblclick();
  await expect(page.locator("#user-select")).toBeDisabled();
  const dialog = page.locator("#confirm-dialog");
  await expect(dialog).toContainText("Delete Alice?");
  await expect(dialog).toContainText("This also deletes their 1 saved count.");
  await dialog.getByRole("button", { name: "Delete user" }).click();

  await expect(page.locator("#user-select")).toHaveValue(/.+/);
  await expect(page.locator("#user-select option")).toHaveText(["Bob"]);
  await expect(page.locator("#user-select")).toBeEnabled();
  await expect(page.locator("#delete-user-btn")).toBeEnabled();
  expect(deletes).toHaveLength(1);
  await expect(page.locator("#status")).not.toHaveClass(/is-error/);
});

test("switching users never shows the previous user's counts", async ({ page, request }) => {
  const alice = await addUser(request, "Alice");
  const bob = await addUser(request, "Bob");
  await addCount(request, alice.id, "Float", { 5000: 1 });
  await openAs(page, alice);
  await expect(page.locator(".history-item")).toHaveCount(1);

  let release;
  const gate = new Promise((resolve) => (release = resolve));
  await page.route(`**/api/users/${bob.id}/sessions`, async (route) => {
    await gate;
    await route.continue();
  });

  await page.locator("#user-select").selectOption(bob.id);
  await expect(page.locator(".history-item")).toHaveCount(0);
  await expect(page.locator("#history-empty")).toHaveText("Loading saved counts…");
  release();
  await expect(page.locator("#history-empty")).toHaveText(/No saved counts yet/);
});

test("picking a user deleted in another tab refreshes the list", async ({ page, request }) => {
  const alice = await addUser(request, "Alice");
  const bob = await addUser(request, "Bob");
  await openAs(page, alice);

  await request.delete(`/api/users/${bob.id}`); // what another tab would do
  await page.locator("#user-select").selectOption(bob.id);

  await expect(page.locator("#status")).toHaveText(
    "That user no longer exists, so the user list was refreshed.",
  );
  await expect(page.locator("#user-select option")).toHaveText(["Alice"]);
});

test("saving for a user deleted elsewhere keeps the typed count", async ({ page, request }) => {
  const alice = await addUser(request, "Alice");
  await addUser(request, "Bob");
  await openAs(page, alice);

  await page.locator("#count-5000").fill("3");
  await page.locator("#label-input").fill("Evening");
  await request.delete(`/api/users/${alice.id}`);
  await page.getByRole("button", { name: "Save count" }).click();

  await expect(page.locator("#status")).toContainText("Your count is still here");
  await expect(page.locator("#user-select option")).toHaveText(["Bob"]);
  await expect(page.locator("#count-5000")).toHaveValue("3");
  await expect(page.locator("#label-input")).toHaveValue("Evening");
});

test("count input errors don't erase other messages", async ({ page, request }) => {
  const alice = await addUser(request, "Alice");
  const bob = await addUser(request, "Bob");
  await openAs(page, alice);

  await page.route(`**/api/users/${bob.id}/sessions`, (route) => route.abort());
  await page.locator("#user-select").selectOption(bob.id);
  const status = page.locator("#status");
  await expect(status).toHaveText(/Could not load saved counts/);

  const input = page.locator("#count-5000");
  const inputError = page.locator("#input-error");
  await input.fill("-1");
  await expect(inputError).toHaveText("Counts must be whole numbers, 0 or more.");
  await expect(page.getByRole("button", { name: "Save count" })).toBeDisabled();
  await input.fill("1");
  await expect(inputError).toBeHidden();
  await expect(status).toHaveText(/Could not load saved counts/);
});
