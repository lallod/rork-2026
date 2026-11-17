## Summary

- 

## Verification

- [ ] `pnpm ci:check`
- [ ] API health returns `databaseReachable: true` when Postgres is configured
- [ ] Rork preview loads on `http://localhost:8091`
- [ ] No local `.env`, logs, build output, or nested legacy repo files are included

## Product Scope

- [ ] Active app keeps Groups removed from the MVP surface
- [ ] Services, Events, People, Ask, Home, and Profile remain reachable
- [ ] Backend changes preserve demo fallback behavior

## Deployment Notes

- [ ] Production `DATABASE_URL` configured
- [ ] Production `JWT_SECRET` configured
- [ ] Production CORS origins configured
- [ ] Stripe/payment keys configured only when payment work starts
- [ ] EAS/App Store/Play Store credentials configured only for release builds

