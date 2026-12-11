#!/bin/sh
# npm continues to launch the legacy Vite app during the migration.
if [ "${npm_config_user_agent%%/*}" = npm ]; then
  exec vite "$@"
fi
exec bun run --parallel --filter "@gh/web" --filter "@gh/server" dev "$@"
