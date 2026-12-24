<?php

declare(strict_types=1);

/**
 * Demo-record cleanup for a development database: always two separate, reviewed steps.
 *
 *   php api/database/demo-cleanup.php --make-plan --out=plan.json
 *       READ ONLY. Matches records against seed-fingerprint.json (every key of an entry must match to be
 *       "confirmed"; a partial match is only "review"), follows the real foreign keys and append-only
 *       triggers, and writes a record-level plan: table, id, match, proposed action, dependent-row counts
 *       and conflicts with genuine records. Exports no names, full emails, credentials or balances.
 *
 *   --scope=team limits the plan to staff accounts (every role except student and affiliate); the scope is
 *   stored in the plan, and applying a plan always uses the scope it was reviewed with.
 *
 *   php api/database/demo-cleanup.php --apply-plan=plan.json --backup=dump.sql [--approve-review=t:id,…] [--commit]
 *       Refuses in production, refuses if the database changed since the plan was made, and requires a
 *       recent non-empty backup. One transaction: hard deletes child-first, then soft removals, then
 *       post-checks. Without --commit it reports and rolls back.
 *
 * Never touched: super admins and protected accounts, review/conflict records, reference and settings
 * tables, and anything in an append-only ledger (a demo record tied to one is soft-removed instead).
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
require dirname(__DIR__) . '/bootstrap.php';

use App\Core\Config;
use App\Core\Database as DB;

/** Child columns whose SET NULL rule hides ownership: deleting the parent must remove these rows too. */
const OWNED_SET_NULL = ['orders.student_id', 'customers.student_id', 'referrals.student_id', 'students.user_id'];
/** Tables whose rows the planner classifies itself; a cascade may only remove confirmed ones. */
const CANDIDATE_TABLES = ['users', 'students', 'courses', 'course_instructors', 'course_categories', 'student_groups',
    'affiliates', 'commission_rules', 'loyalty_rewards'];
/** History that names a record: a hard delete would detach it, so such records are soft-removed instead. */
const HISTORY_REFS = ['user_activity_logs.user_id', 'mail_outbox.recipient_user_id'];
/** Tables whose migrations add a BEFORE DELETE trigger that blocks every delete. */
const APPEND_ONLY = ['wallets', 'wallet_transactions', 'payout_requests', 'payout_transactions', 'loyalty_transactions',
    'loyalty_redemptions', 'loyalty_earning_rules', 'sales_orders', 'sales_lead_activities', 'sales_follow_ups'];
/** People: a demo record entangled with one of these that is not demo is a conflict for review. */
const PEOPLE = ['users', 'students', 'affiliates'];
/** Reference and configuration data: never removed by this tool. */
const REFERENCE = ['roles', 'permissions', 'role_permissions', 'departments', 'schema_migrations', 'platform_settings',
    'mail_settings', 'lms_settings', 'loyalty_settings', 'loyalty_earning_rules'];
/** How each candidate table is soft-removed (hidden from application flows, history kept). */
const SOFT = [
    'users' => "UPDATE users SET status='inactive', deleted_at=COALESCE(deleted_at, UTC_TIMESTAMP()) WHERE id=?",
    'students' => "UPDATE students SET status='inactive', deleted_at=COALESCE(deleted_at, UTC_TIMESTAMP()) WHERE id=?",
    'courses' => "UPDATE courses SET status='archived', archived_at=COALESCE(archived_at, UTC_TIMESTAMP()) WHERE id=?",
    'course_instructors' => "UPDATE course_instructors SET status='inactive' WHERE id=?",
    'course_categories' => "UPDATE course_categories SET status='inactive' WHERE id=?",
    'student_groups' => "UPDATE student_groups SET status='archived', deleted_at=COALESCE(deleted_at, UTC_TIMESTAMP()) WHERE id=?",
    'affiliates' => "UPDATE affiliates SET status='inactive' WHERE id=?",
    'commission_rules' => "UPDATE commission_rules SET status='inactive' WHERE id=?",
    'loyalty_rewards' => "UPDATE loyalty_rewards SET status='archived' WHERE id=?",
];

$opts = getopt('', ['make-plan', 'out:', 'apply-plan:', 'backup:', 'approve-review:', 'commit', 'fingerprint:', 'scope:']);
$fail = static function (string $message): never {
    fwrite(STDERR, $message . "\n");
    exit(1);
};
if (isset($opts['make-plan']) === isset($opts['apply-plan'])) {
    $fail('Choose exactly one of --make-plan --out=FILE or --apply-plan=FILE --backup=FILE.');
}

$scope = (string) ($opts['scope'] ?? 'all');
if (isset($opts['apply-plan'])) {
    $scope = (string) (json_decode((string) @file_get_contents((string) $opts['apply-plan']), true)['scope'] ?? 'all');
}
if (!in_array($scope, ['all', 'team'], true)) {
    $fail('--scope must be all or team.');
}

$pdo = DB::connect(true);
DB::useConnection($pdo);
$db = (string) DB::value('SELECT DATABASE()');
$fingerprintFile = (string) ($opts['fingerprint'] ?? __DIR__ . '/seed-fingerprint.json');
$fingerprint = json_decode((string) @file_get_contents($fingerprintFile), true);
if (!is_array($fingerprint) || !isset($fingerprint['users'], $fingerprint['students'], $fingerprint['courses'])) {
    $fail('Seed fingerprint missing or unreadable: ' . $fingerprintFile);
}

// --------------------------------------------------------------------------------------- schema graph
$fks = DB::all(
    'SELECT k.TABLE_NAME AS child, k.COLUMN_NAME AS col, k.REFERENCED_TABLE_NAME AS parent, k.REFERENCED_COLUMN_NAME AS pcol, r.DELETE_RULE AS rule
       FROM information_schema.KEY_COLUMN_USAGE k
       JOIN information_schema.REFERENTIAL_CONSTRAINTS r
         ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME AND r.TABLE_NAME = k.TABLE_NAME
      WHERE k.TABLE_SCHEMA = ? AND k.REFERENCED_TABLE_NAME IS NOT NULL',
    [$db],
);
$childrenOf = [];
$parentsOf = [];
foreach ($fks as $fk) {
    $childrenOf[$fk['parent']][] = $fk;
    $parentsOf[$fk['child']][] = $fk;
}
$pks = [];
foreach (DB::all("SELECT TABLE_NAME AS t, COLUMN_NAME AS c FROM information_schema.KEY_COLUMN_USAGE
                   WHERE TABLE_SCHEMA = ? AND CONSTRAINT_NAME = 'PRIMARY' ORDER BY TABLE_NAME, ORDINAL_POSITION", [$db]) as $r) {
    $pks[$r['t']][] = $r['c'];
}
// information_schema.TRIGGERS only lists triggers the connecting account holds TRIGGER privilege for, so the
// app user sees none: the append-only tables from the migrations are always included.
$protected = array_values(array_unique(array_merge(APPEND_ONLY, array_column(DB::all("SELECT DISTINCT EVENT_OBJECT_TABLE AS t FROM information_schema.TRIGGERS
                                    WHERE TRIGGER_SCHEMA = ? AND EVENT_MANIPULATION = 'DELETE'", [$db]), 't'))));
$metadata = static fn (string $col): bool => (bool) preg_match('/(_by|^actor_id|^actor_user_id|^manager_user_id)$/', $col);
$rowKey = static function (string $table, array $row) use ($pks): string {
    return $table . ':' . implode(',', array_map(static fn ($c) => (string) $row[$c], $pks[$table] ?? ['id']));
};

// ------------------------------------------------------------------------------------------ planning
$plan = static function () use ($fingerprint, $fingerprintFile, $childrenOf, $parentsOf, $protected, $metadata, $rowKey, $db, $scope): array {
    $candidates = [];
    $add = static function (string $table, array $row, string $match, string $reason, string $label) use (&$candidates, $rowKey): void {
        $candidates[$rowKey($table, $row)] = ['table' => $table, 'id' => (int) $row['id'], 'label' => $label, 'match' => $match, 'reasons' => [$reason], 'row' => $row];
    };
    $index = static function (array $entries, string $key): array {
        $out = [];
        foreach ($entries as $e) {
            $out[mb_strtolower((string) $e[$key])] = $e;
        }
        return $out;
    };
    $reserved = static fn (?string $email): bool => (bool) preg_match('/@(example\.(com|net|org)|[^@]+\.(test|invalid|localhost))$/i', (string) $email);

    $seedUsers = $index($fingerprint['users'], 'email');
    foreach (DB::all('SELECT u.*, r.slug AS role_slug FROM users u JOIN roles r ON r.id = u.role_id') as $u) {
        if ($u['role_slug'] === 'super_admin' || (int) $u['is_protected'] === 1) {
            continue;
        }
        $seed = $seedUsers[mb_strtolower((string) $u['email'])] ?? null;
        $domain = substr((string) strrchr((string) $u['email'], '@'), 1);
        if ($seed && $seed['name'] === $u['full_name'] && (string) $seed['jobTitle'] === (string) $u['job_title'] && $seed['role'] === $u['role_slug']) {
            $add('users', $u, 'confirmed', 'email, name, job title and role match the development seed', "{$u['role_slug']} @{$domain}");
        } elseif ($seed) {
            $add('users', $u, 'review', 'email matches the seed but name/job title/role differ', "{$u['role_slug']} @{$domain}");
        } elseif ($reserved($u['email'])) {
            $add('users', $u, 'review', 'reserved example/test email domain, not a seed record', "{$u['role_slug']} @{$domain}");
        }
    }
    $seedStudents = $index($fingerprint['students'], 'code');
    foreach (DB::all('SELECT * FROM students') as $s) {
        $seed = $seedStudents[mb_strtolower((string) $s['student_code'])] ?? null;
        if ($seed && mb_strtolower((string) $seed['email']) === mb_strtolower((string) $s['email']) && $seed['name'] === $s['full_name']) {
            $add('students', $s, 'confirmed', 'learner number, email and name match the development seed', $s['student_code']);
        } elseif ($seed || isset(array_column($fingerprint['students'], 'code', 'email')[mb_strtolower((string) $s['email'])])) {
            $add('students', $s, 'review', 'learner number or email matches the seed, other fields differ', $s['student_code']);
        } elseif ($reserved($s['email'])) {
            $add('students', $s, 'review', 'reserved example/test email domain, not a seed record', $s['student_code']);
        }
    }
    $pairs = [
        // table => [fingerprint key => column, …], label column
        'courses' => [['code' => 'code', 'title' => 'title'], 'code'],
        'course_instructors' => [['email' => 'email', 'name' => 'name'], 'id'],
        'course_categories' => [['slug' => 'slug', 'name' => 'name'], 'slug'],
        'student_groups' => [['code' => 'code', 'name' => 'name'], 'code'],
        'commission_rules' => [['name' => 'name', 'rateType' => 'rate_type', 'rate' => 'rate', 'notes' => 'notes'], 'id'],
        'loyalty_rewards' => [['name' => 'name', 'slug' => 'slug', 'points' => 'points_cost', 'category' => 'category'], 'id'],
    ];
    foreach ($pairs as $table => [$keys, $labelCol]) {
        $first = array_key_first($keys);
        $seedRows = $index($fingerprint[$table] ?? [], $first);
        foreach (DB::all("SELECT * FROM `{$table}`") as $r) {
            $seed = $seedRows[mb_strtolower((string) $r[$keys[$first]])] ?? null;
            if (!$seed) {
                continue;
            }
            $all = true;
            foreach ($keys as $fkey => $col) {
                $all = $all && mb_strtolower((string) $seed[$fkey]) === mb_strtolower((string) $r[$col]);
            }
            // A name alone is too weak to prove a rule or reward is demo data: those always need review.
            $match = $all && count($keys) > 1 ? 'confirmed' : 'review';
            $add($table, $r, $match, $match === 'confirmed' ? 'all identifying fields match the development seed'
                : 'partial or name-only match with the development seed', (string) $r[$labelCol]);
        }
    }
    $seedAffiliates = $index($fingerprint['affiliates'] ?? [], 'code');
    foreach (DB::all('SELECT a.*, u.email FROM affiliates a JOIN users u ON u.id = a.user_id') as $a) {
        $seed = $seedAffiliates[mb_strtolower((string) $a['partner_code'])] ?? null;
        if ($seed) {
            $all = mb_strtolower((string) $seed['email']) === mb_strtolower((string) $a['email']);
            unset($a['email']);
            $add('affiliates', $a, $all ? 'confirmed' : 'review', $all ? 'partner code and account email match the development seed'
                : 'partner code matches the seed, account email differs', $a['partner_code']);
        }
    }

    if ($scope === 'team') {
        $candidates = array_filter($candidates, static fn ($c) => $c['table'] === 'users'
            && !in_array($c['row']['role_slug'], ['student', 'affiliate'], true));
    }

    // Closure: everything that must go with a record (RESTRICT/CASCADE children and owned SET NULL rows).
    $closure = static function (string $table, array $row) use ($childrenOf, $rowKey): array {
        $set = [];
        $queue = [[$table, $row]];
        while ($queue) {
            [$t, $r] = array_shift($queue);
            $k = $rowKey($t, $r);
            if (isset($set[$k])) {
                continue;
            }
            $set[$k] = [$t, $r];
            foreach ($childrenOf[$t] ?? [] as $fk) {
                if (($fk['rule'] === 'SET NULL' && !in_array("{$fk['child']}.{$fk['col']}", OWNED_SET_NULL, true)) || $r[$fk['pcol']] === null) {
                    continue;
                }
                foreach (DB::all("SELECT * FROM `{$fk['child']}` WHERE `{$fk['col']}` = ?", [$r[$fk['pcol']]]) as $c) {
                    $queue[] = [$fk['child'], $c];
                }
            }
        }
        return $set;
    };
    $sets = [];
    $universe = [];
    foreach ($candidates as $k => $c) {
        if ($c['match'] === 'confirmed') {
            $sets[$k] = $closure($c['table'], $c['row']);
            $universe += $sets[$k];
        }
    }
    foreach ($candidates as $k => &$c) {
        unset($c['row']);
        if ($c['match'] !== 'confirmed') {
            $c['action'] = 'none (needs your review)';
            continue;
        }
        $set = $sets[$k];
        $counts = [];
        $protectedRows = [];
        $conflicts = [];
        $history = [];
        foreach ($set as [$t, $r]) {
            $counts[$t] = ($counts[$t] ?? 0) + 1;
            if (in_array($t, $protected, true)) {
                $protectedRows[$t] = ($protectedRows[$t] ?? 0) + 1;
            }
            if (in_array($t, REFERENCE, true) || ($t === 'users' && (int) ($r['is_protected'] ?? 0) === 1)) {
                $conflicts[] = ['table' => $t, 'id' => $rowKey($t, $r), 'via' => 'reference or protected record in closure'];
            }
            // A cascade must never take a record that is not itself confirmed demo (e.g. a staff-made rule
            // for a demo course).
            $rk = $rowKey($t, $r);
            if ($rk !== $k && in_array($t, CANDIDATE_TABLES, true) && ($candidates[$rk]['match'] ?? null) !== 'confirmed') {
                $conflicts[] = ['table' => $t, 'id' => $rk, 'via' => 'not confirmed demo, would be removed with this record'];
            }
            // Entangled with a person who is not demo (their history would change).
            foreach ($parentsOf[$t] ?? [] as $fk) {
                if (!in_array($fk['parent'], PEOPLE, true) || $metadata($fk['col']) || $r[$fk['col']] === null) {
                    continue;
                }
                $pk = "{$fk['parent']}:{$r[$fk['col']]}";
                if (!isset($universe[$pk])) {
                    $conflicts[] = ['table' => $t, 'id' => $rowKey($t, $r), 'via' => "{$fk['col']} → genuine {$fk['parent']}"];
                }
            }
            // A genuine record that only points here through a business SET NULL column would be altered.
            foreach ($childrenOf[$t] ?? [] as $fk) {
                if ($fk['rule'] !== 'SET NULL' || $metadata($fk['col']) || in_array("{$fk['child']}.{$fk['col']}", OWNED_SET_NULL, true) || $r[$fk['pcol']] === null) {
                    continue;
                }
                if (in_array("{$fk['child']}.{$fk['col']}", HISTORY_REFS, true)) {
                    $n = (int) DB::value("SELECT COUNT(*) FROM `{$fk['child']}` WHERE `{$fk['col']}` = ?", [$r[$fk['pcol']]]);
                    if ($n > 0) {
                        $history[$fk['child']] = ($history[$fk['child']] ?? 0) + $n;
                    }
                    continue;
                }
                foreach (DB::all("SELECT * FROM `{$fk['child']}` WHERE `{$fk['col']}` = ?", [$r[$fk['pcol']]]) as $child) {
                    if (!isset($universe[$rowKey($fk['child'], $child)])) {
                        $conflicts[] = ['table' => $fk['child'], 'id' => $rowKey($fk['child'], $child), 'via' => "{$fk['col']} points at this demo record"];
                    }
                }
            }
        }
        ksort($counts);
        $c['dependents'] = $counts;
        ksort($history);
        $c['appendOnlyRows'] = $protectedRows;
        $c['historyRows'] = $history;
        $c['conflicts'] = array_slice($conflicts, 0, 20);
        $c['conflictCount'] = count($conflicts);
        $keep = $protectedRows !== [] || $history !== [];
        $c['action'] = match (true) {
            $conflicts !== [] => 'none (conflict with genuine records — review)',
            $keep && isset(SOFT[$c['table']]) => 'soft_remove',
            $keep => 'none (append-only or audit history, no soft removal)',
            default => 'hard_delete',
        };
    }
    unset($c);
    ksort($candidates);
    $summary = [];
    foreach ($candidates as $c) {
        $summary[$c['table']][$c['action']] = ($summary[$c['table']][$c['action']] ?? 0) + 1;
    }
    $core = array_map(static fn ($c) => [$c['table'], $c['id'], $c['match'], $c['action'], $c['dependents'] ?? []], array_values($candidates));
    return [
        'database' => $db,
        'environment' => Config::get('app.env'),
        'generatedAtUtc' => gmdate('c'),
        'fingerprint' => basename($fingerprintFile),
        'scope' => $scope,
        'appendOnlyTables' => $protected,
        'summary' => $summary,
        'candidates' => array_values($candidates),
        'planHash' => hash('sha256', json_encode([$db, $scope, $core], JSON_THROW_ON_ERROR)),
        'deletionSets' => array_map(static fn ($s) => array_keys($s), array_intersect_key($sets, array_filter($candidates, static fn ($c) => $c['action'] === 'hard_delete'))),
        'limitations' => 'Matching uses the fingerprint of the current seeder; records edited after seeding become review items. '
            . 'Soft removal hides records from application lists and sign-in but keeps them, with their ledgers, in the database.',
    ];
};

if (isset($opts['make-plan'])) {
    $out = (string) ($opts['out'] ?? '');
    if ($out === '') {
        $fail('--out=FILE is required.');
    }
    $pdo->exec('SET SESSION TRANSACTION READ ONLY');
    $pdo->exec('START TRANSACTION WITH CONSISTENT SNAPSHOT');
    $result = $plan();
    $pdo->exec('ROLLBACK'); // the snapshot was opened in SQL, so it is closed in SQL
    file_put_contents($out, json_encode($result, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR) . "\n");
    echo json_encode(['database' => $result['database'], 'planHash' => $result['planHash'], 'summary' => $result['summary']], JSON_UNESCAPED_UNICODE) . "\n";
    exit(0);
}

// ------------------------------------------------------------------------------------------ applying
if (Config::get('app.env', 'production') === 'production') {
    $fail('Refused: demo cleanup never runs with APP_ENV=production.');
}
$reviewed = json_decode((string) @file_get_contents((string) $opts['apply-plan']), true);
if (!is_array($reviewed) || empty($reviewed['planHash'])) {
    $fail('The reviewed plan file is missing or unreadable.');
}
$backup = (string) ($opts['backup'] ?? '');
if ($backup === '' || !is_file($backup) || filesize($backup) < 1024 || filemtime($backup) < time() - 86400) {
    $fail('A non-empty backup taken in the last 24 hours is required (--backup=FILE).');
}
$approved = array_filter(array_map('trim', explode(',', (string) ($opts['approve-review'] ?? ''))));
if ($approved !== []) {
    $fail('Review items are never applied automatically: re-plan after resolving them, or confirm them as demo first.');
}
$pdo->beginTransaction();
$current = $plan();
if ($current['planHash'] !== $reviewed['planHash'] || $current['database'] !== $reviewed['database']) {
    $pdo->rollBack();
    $fail('Refused: the database changed since the plan was reviewed. Make and review a new plan.');
}
$tables = array_column(DB::all('SELECT TABLE_NAME AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = \'BASE TABLE\'', [$db]), 't');
$countAll = static function () use ($tables): array {
    $out = [];
    foreach ($tables as $t) {
        $out[$t] = (int) DB::value("SELECT COUNT(*) FROM `{$t}`");
    }
    return $out;
};
$before = $countAll();
$owner = DB::all("SELECT u.id, u.status, u.deleted_at FROM users u JOIN roles r ON r.id = u.role_id WHERE r.slug = 'super_admin' OR u.is_protected = 1");

// Hard deletes: the union of every approved deletion set, children before parents (FK errors retried).
$pending = [];
foreach ($current['deletionSets'] as $keys) {
    foreach ($keys as $key) {
        [$t, $id] = explode(':', $key, 2);
        $pending[$key] = [$t, $id];
    }
}
$planned = [];
foreach ($pending as [$t]) {
    $planned[$t] = ($planned[$t] ?? 0) + 1;
}
for ($pass = 0; $pending && $pass < 50; $pass++) {
    $progress = false;
    foreach ($pending as $key => [$t, $id]) {
        $cols = $pks[$t] ?? ['id'];
        $values = explode(',', $id);
        $where = implode(' AND ', array_map(static fn ($c) => "`{$c}` = ?", $cols));
        try {
            DB::query("DELETE FROM `{$t}` WHERE {$where}", $values);
            unset($pending[$key]);
            $progress = true;
        } catch (PDOException $e) {
            if (!in_array((int) ($e->errorInfo[1] ?? 0), [1451], true)) {
                $pdo->rollBack();
                $fail("Stopped and rolled back: {$t} delete failed ({$e->errorInfo[1]}).");
            }
        }
    }
    if (!$progress) {
        break;
    }
}
if ($pending) {
    $pdo->rollBack();
    $fail('Stopped and rolled back: ' . count($pending) . ' planned rows could not be deleted without breaking a dependency.');
}
$soft = 0;
foreach ($current['candidates'] as $c) {
    if ($c['action'] === 'soft_remove') {
        $soft += DB::query(SOFT[$c['table']], [$c['id']])->rowCount() >= 0 ? 1 : 0;
    }
}

// Post-checks: append-only ledgers and the owner account untouched; deletions exactly as planned.
$after = $countAll();
$problems = [];
foreach ($tables as $t) {
    $expected = $before[$t] - ($planned[$t] ?? 0);
    if ($after[$t] !== $expected) {
        $problems[] = "{$t}: {$before[$t]} → {$after[$t]} (planned −" . ($planned[$t] ?? 0) . ')';
    }
}
if (DB::all("SELECT u.id, u.status, u.deleted_at FROM users u JOIN roles r ON r.id = u.role_id WHERE r.slug = 'super_admin' OR u.is_protected = 1") !== $owner) {
    $problems[] = 'super admin / protected accounts changed';
}
$report = ['database' => $db, 'planHash' => $current['planHash'], 'hardDeletedRows' => $planned, 'softRemoved' => $soft, 'problems' => $problems];
if ($problems !== [] || !isset($opts['commit'])) {
    $pdo->rollBack();
    $report['result'] = $problems !== [] ? 'ROLLED BACK (post-check failed)' : 'DRY RUN — rolled back; add --commit to apply';
    echo json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE) . "\n";
    exit($problems !== [] ? 1 : 0);
}
$pdo->commit();
$report['result'] = 'COMMITTED';
echo json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE) . "\n";
