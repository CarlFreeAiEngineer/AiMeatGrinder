// Run with uv run tests/view/look.py --phone js:tests/view/dialogs.js
// Also try --size 568x320 instead of --phone for a short screen.
async () => {
  const $ = (id) => document.getElementById(id);
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  function checkDialog(id, close, opener) {
    const dialog = $(id);
    check(dialog.matches(":modal") && dialog.contains(document.activeElement), "Focus should be in the dialog");
    check(dialog.firstElementChild.scrollTop === 0, "Start at the top");
    check(dialog.scrollWidth <= innerWidth, "The dialog should fit the screen");
    for (const key of ["m", "h", "s"]) dispatchEvent(new KeyboardEvent("keydown", { key }));
    check(document.body.dataset.mode === "follow" && !document.body.classList.contains("bare"), "Camera controls should wait");
    check($("b-sound").getAttribute("aria-pressed") === "false", "Sound should stay off");
    $(close).focus();
    const box = $(close).getBoundingClientRect();
    check(box.top >= 0 && box.bottom <= innerHeight, "Close should be reachable");
    $(close).click();
    check(!dialog.open && document.activeElement === opener, "Focus should return to the opener");
  }
  $("b-follow").click();
  $("b-send").click();
  checkDialog("send", "b-close", $("b-send"));
  $("b-send").click();
  checkDialog("send", "b-close", $("b-send"));
  for (let n = 0; n < 3 && $("board-t").textContent !== "Wall of exploits"; n++) $("board-t").click();
  const entry = () => document.querySelector("#top .cheat");
  for (let n = 0; n < 50 && !entry(); n++) await new Promise((ok) => setTimeout(ok, 100));
  check(entry(), "An exploit should be listed");
  entry().click();
  checkDialog("cheat", "x-close", entry());
  return "Both dialogs passed";
}
