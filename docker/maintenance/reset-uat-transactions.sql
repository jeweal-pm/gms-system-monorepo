BEGIN;

DO $uat_guard$
DECLARE
  missing_tables text;
BEGIN
  IF current_database() <> 'gms_system' THEN
    RAISE EXCEPTION 'UAT transaction reset refused: unexpected database';
  END IF;

  SELECT string_agg(required.name, ', ' ORDER BY required.name)
    INTO missing_tables
    FROM unnest(ARRAY[
      'partner.quotation', 'partner.quotation_line', 'partner.quotation_charge', 'partner.quotation_line_photo',
      'partner.memo_out', 'partner.memo_out_line', 'partner.memo_out_charge',
      'partner.memo_out_return', 'partner.memo_out_return_line', 'partner.memo_out_return_charge',
      'partner.memo_receive', 'partner.memo_receive_line', 'partner.memo_receive_line_photo', 'partner.memo_receive_charge',
      'partner.memo_stock', 'partner.memo_return', 'partner.memo_return_line', 'partner.memo_return_charge',
      'partner.reserve', 'partner.reserve_line', 'partner.reserve_charge', 'partner.reserve_line_photo',
      'partner.purchase_order', 'partner.purchase_order_line', 'partner.purchase_order_charge', 'partner.purchase_order_line_photo',
      'partner.memo_return_line_photo', 'partner.memo_out_line_photo', 'partner.memo_out_return_line_photo',
      'partner.purchase', 'partner.purchase_line', 'partner.purchase_charge', 'partner.purchase_line_photo',
      'partner.notification_event', 'partner.notification_recipient', 'partner.sale_consumption', 'partner.sale_consumption_line',
      'partner.sale_consumption_own_line',
      'partner.inventory_sync_op', 'partner.reserve_line_alloc', 'partner.memo_out_line_alloc', 'partner.memo_return_line_alloc',
      'partner.purchase_line_alloc', 'partner.memo_out_return_line_alloc', 'partner.payable', 'partner.payable_line', 'partner.payable_payment',
      'partner.stored_files', 'partner.load_allocation_line',
      'inventory.load_to_stock', 'inventory.load_to_stock_row', 'inventory.load_to_stock_row_photo',
      'inventory.load_to_stock_row_source', 'inventory.load_to_stock_source', 'inventory.master_sync_op',
      'inventory.notification_event', 'inventory.notification_recipient', 'inventory.stock', 'inventory.stock_adjustment',
      'inventory.stock_adjustment_line', 'inventory.stock_hold', 'inventory.stock_hold_document', 'inventory.stock_movement',
      'inventory.stock_photo', 'inventory.stored_file', 'inventory.sale', 'inventory.sale_charge', 'inventory.sale_line',
      'inventory.sale_line_photo', 'inventory.sale_line_ref_photo', 'inventory.sale_sync_op', 'inventory.sale_line_alloc',
      'inventory.stock_transfer', 'inventory.stock_transfer_line', 'inventory.merge_split', 'inventory.merge_split_source',
      'inventory.merge_split_result', 'inventory.merge_split_result_photo', 'inventory.receivable', 'inventory.receivable_line',
      'inventory.receivable_payment'
    ]) AS required(name)
   WHERE to_regclass(required.name) IS NULL;

  IF missing_tables IS NOT NULL THEN
    RAISE EXCEPTION 'UAT transaction reset refused: required transaction tables are missing: %', missing_tables;
  END IF;
END
$uat_guard$;

-- Do not use CASCADE: an unexpected FK must abort this transaction instead of broadening the delete scope.
-- Preserve auth/license, master/setup/configuration tables, document numbering, and Stock ID issuance history.
TRUNCATE TABLE
  "partner"."quotation_line_photo",
  "partner"."memo_receive_line_photo",
  "partner"."purchase_order_line_photo",
  "partner"."reserve_line_photo",
  "partner"."memo_return_line_photo",
  "partner"."memo_out_line_photo",
  "partner"."memo_out_return_line_photo",
  "partner"."purchase_line_photo",
  "partner"."payable_payment",
  "partner"."payable_line",
  "partner"."payable",
  "partner"."reserve_line_alloc",
  "partner"."memo_out_line_alloc",
  "partner"."memo_return_line_alloc",
  "partner"."purchase_line_alloc",
  "partner"."memo_out_return_line_alloc",
  "partner"."sale_consumption_line",
  "partner"."sale_consumption",
  "partner"."inventory_sync_op",
  "partner"."notification_recipient",
  "partner"."notification_event",
  "partner"."load_allocation_line",
  "partner"."sale_consumption_own_line",
  "partner"."quotation_charge",
  "partner"."quotation_line",
  "partner"."quotation",
  "partner"."memo_out_return_charge",
  "partner"."memo_out_return_line",
  "partner"."memo_out_return",
  "partner"."memo_out_charge",
  "partner"."memo_out_line",
  "partner"."memo_out",
  "partner"."memo_receive_charge",
  "partner"."memo_receive_line",
  "partner"."memo_receive",
  "partner"."memo_return_charge",
  "partner"."memo_return_line",
  "partner"."memo_return",
  "partner"."reserve_charge",
  "partner"."reserve_line",
  "partner"."reserve",
  "partner"."purchase_order_charge",
  "partner"."purchase_order_line",
  "partner"."purchase_order",
  "partner"."purchase_charge",
  "partner"."purchase_line",
  "partner"."purchase",
  "partner"."memo_stock",
  "inventory"."load_to_stock_row_photo",
  "inventory"."load_to_stock_row_source",
  "inventory"."master_sync_op",
  "inventory"."notification_recipient",
  "inventory"."notification_event",
  "inventory"."stock_photo",
  "inventory"."stock_movement",
  "inventory"."stock_hold_document",
  "inventory"."stock_hold",
  "inventory"."stock_adjustment_line",
  "inventory"."stock_adjustment",
  "inventory"."sale_line_photo",
  "inventory"."sale_line_ref_photo",
  "inventory"."sale_sync_op",
  "inventory"."sale_line_alloc",
  "inventory"."sale_charge",
  "inventory"."sale_line",
  "inventory"."sale",
  "inventory"."stock_transfer_line",
  "inventory"."stock_transfer",
  "inventory"."merge_split_result_photo",
  "inventory"."merge_split_result",
  "inventory"."merge_split_source",
  "inventory"."merge_split",
  "inventory"."receivable_payment",
  "inventory"."receivable_line",
  "inventory"."receivable",
  "inventory"."load_to_stock_source",
  "inventory"."load_to_stock_row",
  "inventory"."load_to_stock",
  "inventory"."stock",
  "inventory"."stored_file";

-- The company profile/logo and any future master files have other source types and remain intact.
DELETE FROM "partner"."stored_files"
WHERE "source_type" = ANY (ARRAY[
  'quotation.line-photo',
  'memo_receive.line-photo',
  'purchase_order.line-photo',
  'reserve.line-photo',
  'memo_return.line-photo',
  'memo_out.line-photo',
  'memo_out_return.line-photo',
  'purchase.line-photo',
  'payable.slip'
]::varchar[]);

COMMIT;
