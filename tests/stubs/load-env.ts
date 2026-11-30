import { config } from "dotenv";
import { assertLocalSupabaseUrl } from "../support/local-supabase";

config({ path: ".env.local", quiet: true });

// Integration tests use the service-role key (directly and through lib/): local only.
assertLocalSupabaseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL);
