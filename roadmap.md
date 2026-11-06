# TES improvement roadmap

- [ ] Refresh shared design, logo, navigation and account interfaces.
- [ ] Separate and secure administrator access with database-validated permissions.
- [ ] Verify installed schema and deploy safe existing backend functions.
- [ ] Improve withdrawal reliability and document live payment blockers.
- [ ] List production credentials and setup requirements.
- [ ] Run focused tests and check desktop/mobile journeys.
## Latest package import
- [x] Copy tes-security-ux-legal_2 package into matching app and function folders, replacing overlaps.
- [x] Deploy the package’s 21 Edge Functions.
- [ ] Apply roles-and-broadcasts SQL: blocked because the supplied SQL creates tables without required grants; preserve unchanged pending corrected SQL.

## Final package import
- [ ] Copy tes-final.zip app source, replacing overlaps unchanged.
- [ ] Apply included Supabase updates and deploy included Edge Functions.
