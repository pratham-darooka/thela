export class MenuNotFoundError extends Error {
  constructor(public readonly menuId: string) {
    super(`Menu not found: ${menuId}`);
    this.name = "MenuNotFoundError";
  }
}

export class SessionNotFoundError extends Error {
  constructor(public readonly sessionId: string) {
    super(`Session not found: ${sessionId}`);
    this.name = "SessionNotFoundError";
  }
}

/** A model or speech provider failed. The message must not contain secrets. */
export class ProviderError extends Error {
  constructor(
    public readonly provider: string,
    message: string,
    public readonly status?: number,
  ) {
    super(`${provider}: ${message}`);
    this.name = "ProviderError";
  }
}

/** A model returned output that does not match the required shape. */
export class ModelOutputError extends Error {
  constructor(
    public readonly provider: string,
    message: string,
  ) {
    super(`${provider}: ${message}`);
    this.name = "ModelOutputError";
  }
}

/** An optional adapter (speech input or speech output) is not configured. */
export class AdapterNotConfiguredError extends Error {
  constructor(public readonly portName: string) {
    super(`${portName} adapter is not configured`);
    this.name = "AdapterNotConfiguredError";
  }
}
