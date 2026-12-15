import type { OrderSink, OrderToPlace, PlacedOrder, SessionStore, StoredSession } from "@voice-kiosk/core";

/** Keeps session state in process memory. Data is cloned on the way in and out. */
export class InMemorySessionStore implements SessionStore {
  private readonly sessions = new Map<string, StoredSession>();

  async load(id: string): Promise<StoredSession | undefined> {
    const session = this.sessions.get(id);
    return session ? structuredClone(session) : undefined;
  }

  async save(session: StoredSession): Promise<void> {
    this.sessions.set(session.id, structuredClone(session));
  }
}

/** Records confirmed orders in process memory. Use it for demos, tests, and evals. */
export class InMemoryOrderSink implements OrderSink {
  private readonly placed: OrderToPlace[] = [];
  private nextNumber = 1;

  async place(order: OrderToPlace): Promise<PlacedOrder> {
    const externalId = `order-${String(this.nextNumber++).padStart(3, "0")}`;
    this.placed.push(structuredClone(order));
    return { externalId };
  }

  get orders(): readonly OrderToPlace[] {
    return this.placed;
  }
}
