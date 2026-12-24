import { HttpStatus } from "@nestjs/common";
import { partnerException } from "../common/errors";
import { persistenceErrorMapper } from "../common/persistence";

export const customerNotFound = () => partnerException("CUSTOMER_NOT_FOUND", HttpStatus.NOT_FOUND);
export const customerStale = () => partnerException("CUSTOMER_STALE", HttpStatus.CONFLICT);
/** Tester list 2026-12 #1: a document or stock still names the customer; turn Active off instead. */
export const customerInUse = () => partnerException("CUSTOMER_IN_USE", HttpStatus.CONFLICT);
export const customerCodeTaken = () => partnerException("CUSTOMER_CODE_TAKEN", HttpStatus.CONFLICT, [{ path: "code", code: "duplicate" }]);

/**
 * Maps Prisma/driver errors explicitly (error-handling.md "Partner implementation rules").
 * Passes through errors that are already partner HTTP exceptions.
 */
export const mapPersistenceError = persistenceErrorMapper({
  entity: "customer",
  logContext: "Customer",
  codeKeyMarker: "code_key",
  notFound: customerNotFound,
  codeTaken: customerCodeTaken,
  inUse: customerInUse,
});
