#!/usr/bin/env bash

# On an unlinked runner any one of these variables puts CLI 0.1.39 into Solo
# mode, hiding workspace commands. Only isolate the management subprocess.
aidap_cli() {
  env -u SUPABASE_URL -u SUPABASE_ANON_KEY -u SUPABASE_SERVICE_ROLE_KEY \
    byted-supabase-cli "$@"
}
