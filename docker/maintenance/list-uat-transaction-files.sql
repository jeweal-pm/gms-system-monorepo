SELECT 'partner' || '|' || "bucket" || '|' || "object_key"
FROM "partner"."stored_files"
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
]::varchar[])
UNION ALL
SELECT 'inventory' || '|' || "bucket" || '|' || "object_key"
FROM "inventory"."stored_file";
