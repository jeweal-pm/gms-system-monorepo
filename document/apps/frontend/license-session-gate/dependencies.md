# Frontend dependency decisions: license session gate

- UI revision: 1 (draft)
- Central ledger: [tech-stack.md](../../../adr/tech-stack.md)
- Status: no additional packages

| Package / workspace | Status | TODO IDs | Evidence / use | Alternatives | Cost | Approval | Installed version |
|---|---|---|---|---|---|---|---|
| Better Auth client | installed | FE-LSG-001/002 | Existing `authClient` session/sign-out operations | None | Existing runtime cost | Existing ADR-0008 | From workspace lockfile |
| tRPC + TanStack Query | installed | FE-LSG-001/003 | Existing `authTrpc.license.status` and `.activate` | Direct fetch would bypass typed contract | Existing runtime cost | Existing approved auth-license revision 2 | From workspace lockfile |
| Coordinated refresh helper | project code | FE-LSG-001/002/004 | Existing `renewAccess` and tab coordination | New coordination library unnecessary | No package cost | Existing implementation | N/A |

No package, service, image, manifest, lockfile, or API proposal is part of this revision.
