import { EXCEL_ROWS_MAX } from "./limits";

/** A ROWS choice over its cap (S-10): the PDF (1,000) or the Excel file (5,000). */
export class ExcelCapError extends Error {
  readonly rows: number;
  readonly cap: number;
  constructor(rows: number, cap = EXCEL_ROWS_MAX) {
    super("ROWS_CAP");
    this.name = "ExcelCapError";
    this.rows = rows;
    this.cap = cap;
  }
}
