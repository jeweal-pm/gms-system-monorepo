-- lot-based-stock Revision 2 (ADR-0055 R2, owner approval 2026-12-08), master part. Memo Stock is UNCHANGED (owner 2026-12-08:
-- `memo_stock.lot_key` is not rebuilt; unlotted Memo Stock rows stay groups of one). Inventory redefines `stock.lot_key` in
-- 20261208090000_own_lot_key_without_price (deployed after master): every non-certificate own stock gets an `OL` key without price.
-- Guard only (no schema change): abort if a Quotation / Reserve / Memo Out line already stores an `OL` key; such a key would
-- silently change meaning (none can exist since 2026-11-21, when own stock was keyed `OS` + id). Stored `OS` keys stay valid:
-- they resolve to the stock's current group at save / apply (SA-LOT-R2-08). Rollback: nothing to undo (see ../../rollback).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "partner"."quotation_line" WHERE "lot_key" LIKE 'OL%')
     OR EXISTS (SELECT 1 FROM "partner"."reserve_line" WHERE "lot_key" LIKE 'OL%')
     OR EXISTS (SELECT 1 FROM "partner"."memo_out_line" WHERE "lot_key" LIKE 'OL%') THEN
    RAISE EXCEPTION 'own_lot_key_guard: document lines store OL keys; re-key them before inventory 20261208090000_own_lot_key_without_price';
  END IF;
END $$;
