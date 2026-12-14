import type { DeviceEvent } from "./contracts";
type Handler = (event: DeviceEvent) => void;
export class DeviceEventBus {
  private seen = new Set<string>();
  private handlers = new Map<string, Set<Handler>>();
  subscribe(event: string, handler: Handler) {
    const group = this.handlers.get(event) || new Set<Handler>();
    group.add(handler);
    this.handlers.set(event, group);
    return () => {
      group.delete(handler);
    };
  }
  dispatch(event: DeviceEvent) {
    if (this.seen.has(event.eventId)) return false;
    this.seen.add(event.eventId);
    if (this.seen.size > 1000)
      this.seen.delete(this.seen.values().next().value!);
    for (const handler of this.handlers.get(event.event) || []) handler(event);
    return true;
  }
}
export const deviceEvents = new DeviceEventBus();
export interface AssetGenerator {
  generate(input: { description: string }): Promise<{ jobId: string }>;
  status(
    jobId: string,
  ): Promise<{ state: "pending" | "ready" | "failed"; assetId?: string }>;
}
