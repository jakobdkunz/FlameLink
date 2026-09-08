export function functionHandler<Context, Args, Result>(registeredFunction: unknown) {
  return (registeredFunction as {
    _handler: (ctx: Context, args: Args) => Promise<Result>;
  })._handler;
}
