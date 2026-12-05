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
  const carol = await addUser(request, "Carol");
  await openAs(page, alice);

  await page.locator("#count-5000").fill("3");
  await page.locator("#label-input").fill("Evening");
  await request.delete(`/api/users/${alice.id}`);
  await page.getByRole("button", { name: "Save count" }).click();

  await expect(page.locator("#status")).toHaveText(
    "That user no longer exists. Your count is still here: choose a user and save it.",
  );
  await expect(page.locator("#user-select option")).toHaveText(["Bob", "Carol"]);
  await expect(page.locator("#count-5000")).toHaveValue("3");
  await expect(page.locator("#label-input")).toHaveValue("Evening");

  // Doing what the message says must not lose the count.
  await page.locator("#user-select").selectOption(carol.id);
  await expect(page.locator("#history-empty")).toHaveText(/No saved counts yet/);
  await expect(page.locator("#count-5000")).toHaveValue("3");
  await page.getByRole("button", { name: "Save count" }).click();
  await expect(page.locator("#status")).toHaveText('Saved "Evening".');
  await expect(page.locator(".history-item")).toHaveCount(1);
  await expect(page.locator("#count-5000")).toHaveValue("");
});

test("saving for the last user, deleted elsewhere, keeps the count for a new user", async ({
  page,
  request,
}) => {
  const alice = await addUser(request, "Alice");
  await openAs(page, alice);

  await page.locator("#count-1000").fill("4");
  await request.delete(`/api/users/${alice.id}`);
  await page.getByRole("button", { name: "Save count" }).click();
  await expect(page.locator("#status")).toHaveText(
    "That user no longer exists. Your count is still here: add a user, then save it.",
  );

  await page.getByRole("button", { name: "New user" }).click();
  await page.locator("#new-user-name").fill("Dana");
  await page.getByRole("button", { name: "Add user" }).click();
  await expect(page.locator("#user-select option")).toHaveText(["Dana"]);
  await expect(page.locator("#count-1000")).toHaveValue("4");
});

test("updating a count deleted elsewhere keeps the changes as a new count", async ({
  page,
  request,
}) => {
  const alice = await addUser(request, "Alice");
  const session = await addCount(request, alice.id, "Float", { 1000: 1 });
  await openAs(page, alice);

  await page.locator(".history-item").getByRole("button", { name: "Edit" }).click();
  await page.locator("#count-1000").fill("2");
  await request.delete(`/api/sessions/${session.id}`);
  await page.getByRole("button", { name: "Update count" }).click();

  await expect(page.locator("#status")).toHaveText(
    "That saved count was deleted elsewhere. Your changes are still here: choose Save count to save them as a new count.",
  );
  await expect(page.locator("#user-select")).toHaveValue(alice.id);
  await expect(page.locator("#sheet-title")).toHaveText("New count");
  await expect(page.locator("#count-1000")).toHaveValue("2");
  await expect(page.locator(".history-item")).toHaveCount(0);
});

test("updating a count whose user was deleted elsewhere leaves edit mode", async ({
  page,
  request,
}) => {
  const alice = await addUser(request, "Alice");
  await addUser(request, "Bob");
  await addCount(request, alice.id, "Float", { 1000: 1 });
  await openAs(page, alice);

  await page.locator(".history-item").getByRole("button", { name: "Edit" }).click();
  await page.locator("#count-1000").fill("2");
  await request.delete(`/api/users/${alice.id}`);
  await page.getByRole("button", { name: "Update count" }).click();

  await expect(page.locator("#status")).toHaveText(
    "That user no longer exists. Your count is still here: choose a user and save it.",
  );
  await expect(page.locator("#user-select option")).toHaveText(["Bob"]);
  await expect(page.locator("#sheet-title")).toHaveText("New count");
  await expect(page.locator("#count-1000")).toHaveValue("2");
});

test("a failed save keeps its message when the next user's counts can't load", async ({
  page,
  request,
}) => {
  const alice = await addUser(request, "Alice");
  const bob = await addUser(request, "Bob");
  await openAs(page, alice);

  await page.route(`**/api/users/${bob.id}/sessions`, (route) => route.abort());
  await page.locator("#count-5000").fill("1");
  await request.delete(`/api/users/${alice.id}`);
  await page.getByRole("button", { name: "Save count" }).click();

  const status = page.locator("#status");
  await expect(status).toContainText("Your count is still here");
  await expect(status).toContainText("Could not load saved counts");
});

test("recovery reloads the user list once, then shows an error", async ({ page, request }) => {
  const alice = await addUser(request, "Alice");
  const bob = await addUser(request, "Bob");
  await openAs(page, alice);

  // Bob is listed but the server says he doesn't exist: retrying would loop.
  await page.route(`**/api/users/${bob.id}/sessions`, (route) =>
    route.fulfill({ status: 404, json: { error: "User not found" } }),
  );
  let userListLoads = 0;
  page.on("request", (req) => {
    if (req.method() === "GET" && new URL(req.url()).pathname === "/api/users") userListLoads++;
  });
  await page.locator("#count-5000").fill("1");
  await request.delete(`/api/users/${alice.id}`);
  await page.getByRole("button", { name: "Save count" }).click();

  const status = page.locator("#status");
  await expect(status).toContainText("Your count is still here");
  await expect(status).toContainText("Could not load saved counts: User not found");
  await sleep(300); // give a loop time to show itself
  expect(userListLoads).toBe(1);
});

test("a save that worked still says so when the list can't reload", async ({ page, request }) => {
  const alice = await addUser(request, "Alice");
  await addUser(request, "Bob");
  await openAs(page, alice);

  let release;
  const gate = new Promise((resolve) => (release = resolve));
  await page.route(`**/api/users/${alice.id}/sessions`, async (route) => {
    if (route.request().method() === "POST") {
      await gate; // hold the save so the locked controls can be checked
      await route.continue();
    } else {
      await route.abort(); // the list reload after the save fails
    }
  });
  await page.locator("#count-5000").fill("2");
  await page.locator("#label-input").fill("Float");
  await page.getByRole("button", { name: "Save count" }).click();
  await expect(page.locator("#user-select")).toBeDisabled();
  await expect(page.locator("#new-user-btn")).toBeDisabled();
  await expect(page.locator("#delete-user-btn")).toBeDisabled();
  release();

  const status = page.locator("#status");
  await expect(status).toContainText('Saved "Float".');
  await expect(status).toContainText("The saved counts list could not be reloaded");
  await expect(page.locator("#count-5000")).toHaveValue("");
  await expect(page.locator("#user-select")).toBeEnabled();
});

test("deleting a count already deleted elsewhere removes it from the list", async ({
  page,
  request,
}) => {
  const alice = await addUser(request, "Alice");
  const session = await addCount(request, alice.id, "Float", { 1000: 1 });
  await openAs(page, alice);

  const items = page.locator(".history-item");
  await expect(items).toHaveCount(1);
  await request.delete(`/api/sessions/${session.id}`);
  await items.first().getByRole("button", { name: "Delete" }).click();
  await page.locator("#confirm-dialog").getByRole("button", { name: "Delete count" }).click();

  await expect(items).toHaveCount(0);
  await expect(page.locator("#status")).toHaveText('Deleted "Float".');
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
