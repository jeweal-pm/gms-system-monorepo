import { HttpStatus, Logger } from "@nestjs/common";
import { partnerException, type FieldError } from "../common/errors";
import { isCheckViolation } from "../purchase/purchase.errors";
import { documentErrors, type DocumentErrors } from "../trade-document/document-errors";

/**
 * payable SA rev 2 error-handling.md (SA-PA-19): the shared document codes `PAYABLE_*` from the factory, plus
 * `PAYABLE_EXCEEDS_OUTSTANDING` (409, every failing `lines.N.paidAmount` with `params.outstanding` in the company
 * currency) and `PAYABLE_SLIP_INVALID` (400). A CHECK violation (e.g. `purchase_payable_amounts_check`, 23514) means a
 * guard has a bug: it is logged as `payable.check_violation` and answered as `PAYABLE_CHANGED`, never with the SQL text.
 */
const base = documentErrors("PAYABLE", "Payable", "payable");
const logger = new Logger("Payable");

export const payableExceedsOutstanding = (fields: FieldError[]) => partnerException("PAYABLE_EXCEEDS_OUTSTANDING", HttpStatus.CONFLICT, fields);

export const payableSlipInvalid = (path = "(body)") => partnerException("PAYABLE_SLIP_INVALID", HttpStatus.BAD_REQUEST, [{ path, code: "invalid_slip" }]);

export const payableErrors: DocumentErrors = {
  ...base,
  map: (error: unknown, operation: string) => {
    if (isCheckViolation(error)) {
      logger.error({ event: "payable.check_violation", operation });
      return base.changed();
    }
    return base.map(error, operation);
  },
};
