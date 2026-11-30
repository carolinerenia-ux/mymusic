// Connexion au projet Supabase. Ces deux valeurs sont publiques : les règles de
// supabase/schema.sql protègent les données.
//
// Utilise uniquement la clé « publishable » (sb_publishable_...).
// Ne mets JAMAIS ici la clé secrète (sb_secret_... ou service_role),
// ni la clé YouTube, ni un mot de passe.

export const SUPABASE_URL = 'https://soipkwlnyogiuqflalxt.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_FjUuZa3B763__trxbGEyZw_Nyg3IdZ7';
