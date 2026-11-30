export class Container {
  private services = new Map<string, any>();

  register<T>(token: string, instance: T): this {
    this.services.set(token, instance);
    return this;
  }

  resolve<T>(token: string): T {
    if (!this.services.has(token)) {
      throw new Error(`Service not registered: ${token}`);
    }
    return this.services.get(token) as T;
  }

  has(token: string): boolean {
    return this.services.has(token);
  }
}
