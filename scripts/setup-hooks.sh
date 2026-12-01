#!/bin/sh
# يُثبَّت hook يمنع الـcommit مباشرةً على main.
# الاستخدام: sh scripts/setup-hooks.sh
set -e
HOOK=.git/hooks/pre-commit
cat > "$HOOK" << 'HOOK_BODY'
#!/bin/sh
branch=$(git rev-parse --abbrev-ref HEAD)
if [ "$branch" = "main" ]; then
  echo "❌ لا يُسمح بالـcommit مباشرةً على main — افتح فرعاً جديداً"
  exit 1
fi
HOOK_BODY
chmod +x "$HOOK"
echo "✅ pre-commit hook مُثبَّت"
