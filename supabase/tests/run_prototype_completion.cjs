// Disposable SQL only. Run with the existing local PGlite package path.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const entry = process.argv[2] ? path.resolve(process.argv[2]) : require.resolve('@electric-sql/pglite')
const { PGlite } = require(entry)

process.chdir(path.resolve(__dirname, '../..'))
async function run() {
  const database = await PGlite.create()
  try {
    await database.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE supabase_auth_admin;
      CREATE SCHEMA auth; CREATE SCHEMA campuslink_private;
      CREATE TABLE auth.users(id uuid PRIMARY KEY, email text, email_confirmed_at timestamptz);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
        $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      CREATE TABLE public.profiles(id uuid PRIMARY KEY,full_name text,course text);
      CREATE TABLE campuslink_private.platform_administrators(user_id uuid PRIMARY KEY);
      CREATE FUNCTION campuslink_private.is_verified_student(actor uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS
        $$SELECT EXISTS(SELECT FROM auth.users u WHERE u.id=actor AND u.email_confirmed_at IS NOT NULL
          AND u.email ~* '^[^@[:space:]]+@sd[.]taylors[.]edu[.]my$')$$;
      CREATE FUNCTION campuslink_private.is_platform_administrator() RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS
        $$SELECT campuslink_private.is_verified_student(auth.uid()) AND EXISTS (
          SELECT FROM campuslink_private.platform_administrators WHERE user_id=auth.uid())$$;
      GRANT USAGE ON SCHEMA auth TO authenticated;
    `)
    await database.exec(fs.readFileSync('supabase/migrations/20261212000100_student_entry_requirements.sql', 'utf8'))
    await database.exec(fs.readFileSync('supabase/tests/student_entry_requirements.sql', 'utf8'))
    console.log('PASS signup hook ACL, exact domain and verified profile completion')
    await database.exec(fs.readFileSync('supabase/migrations/20261212000200_academic_forums.sql', 'utf8'))
    await database.exec(fs.readFileSync('supabase/tests/academic_forums.sql', 'utf8'))
    const checks = (await database.exec(fs.readFileSync('supabase/diagnostics/verify_academic_forums.sql','utf8'))).flatMap(result=>result.rows)
    assert.equal(checks.find(row=>row.check_name==='Overall')?.passed,true,JSON.stringify(checks))
    console.log('PASS Academic Forums access, durable threads, version checks, author edits and moderation')
  } finally {
    await database.close()
  }
}

run().catch(error => { console.error(error.message, error.code, error.where); process.exitCode = 1 })
