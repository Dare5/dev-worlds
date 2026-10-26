/* Dev Worlds — public connection settings for Supabase.
 * The publishable key is MEANT to be public: the database's Row-Level
 * Security rules (supabase/schema.sql) are what keep each player's data private.
 * Leave both blank and the site simply runs in guest-only mode.            */
window.DW_CONFIG = {
  supabaseUrl: "https://kqbwikuedvdbcqitxaiz.supabase.co",
  supabaseKey: "sb_publishable_LLYEpklWwVKCm2KhD9wZTA_ccxMxHE6"   // publishable (public) key — never the secret one
};
