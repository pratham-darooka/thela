## Summary

Describe the change in one or two sentences. Link the issue it closes.

## What changed

- 

## How I verified it

- [ ] `npm run typecheck`
- [ ] `npm run lint`
- [ ] `npm test`
- [ ] `npm run eval`
- [ ] `npm run build`
- [ ] UI checked at 1440px and 390px when the change touches the demo

## Checklist

- [ ] Core stays pure TypeScript with zero runtime dependencies.
- [ ] Outside services go through ports in `packages/core`.
- [ ] Tests or evals cover the new behavior.
- [ ] Docs are updated when commands, routes, or behavior change.
- [ ] No keys, `.env` files, or private menu data are in the diff.
