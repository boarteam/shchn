// Some of the app loads from the server only when first needed: the session
// worker, the microphone's audio worklet and the diagram. If the server has
// stopped, or the app was updated since the page opened, that fails and only
// reloading the page helps, so say that rather than guess at another cause.

export class CodeLoadError extends Error {
  constructor(what: string) {
    super(`Couldn't load ${what} from the server: it may have stopped, or the app was updated since this page opened. Reload the page and try again.`);
    this.name = "CodeLoadError";
  }
}
