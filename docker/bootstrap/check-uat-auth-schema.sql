SELECT to_regclass('auth.current_authorization') IS NOT NULL
   AND to_regclass('auth.permission_holders') IS NOT NULL;
