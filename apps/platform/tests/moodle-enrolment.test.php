<?php
declare(strict_types=1);

// Stage L5 — pure checks of the controlled enrolment: eligibility, Moodle account identity (never NOT_FOUND from
// missing data), the overall decision, the explanation of enrol failures, and MoodleClient::enrolOne() against a
// scripted transport: exactly one request with roleid/userid/courseid only, refused while the switch is off, null =
// confirmed, anything unclear after sending = ambiguous. No bootstrap, no .env, no database, no network.
namespace {
    spl_autoload_register(static function (string $class): void {
        if (str_starts_with($class, 'App\\Services\\Lms\\')) {
            $path = dirname(__DIR__) . '/api/app/Services/Lms/' . str_replace('\\', '/', substr($class, 17)) . '.php';
            if (is_file($path)) require $path;
        }
    });

    use App\Services\Lms\Moodle\MoodleClient;
    use App\Services\Lms\Moodle\MoodleEnrolmentChecks as C;
    use App\Services\Lms\Moodle\MoodleException as E;
    use App\Services\Lms\Moodle\MoodleRawResponse;
    use App\Services\Lms\Moodle\MoodleTransport;

    final class ScriptedTransport implements MoodleTransport
    {
        /** @var list<string> */
        public array $bodies = [];
        public function __construct(private MoodleRawResponse $answer) {}
        public function post(string $url, string $formBody, int $timeoutSeconds): MoodleRawResponse
        {
            $this->bodies[] = $formBody;
            return $this->answer;
        }
    }

    $n = 0;
    $fails = 0;
    $check = static function (string $name, bool $ok) use (&$n, &$fails): void {
        $n++;
        $fails += $ok ? 0 : 1;
        echo ($ok ? 'PASS ' : 'FAIL ') . $name . "\n";
    };

    // ------------------------------------------------------------------ eligibility
    $st = ['status' => 'active', 'email' => 'learner@example.test'];
    $en = ['status' => 'active', 'student_id' => 5, 'source' => 'order', 'order_item_id' => 9];
    $or = ['student_id' => 5, 'status' => 'confirmed', 'payment_status' => 'paid', 'order_number' => 'ORD-26-1'];
    $check('eligibility: active learner, active enrolment, confirmed + paid order', C::eligibility($st, $en, $or)['ok'] === true);
    $check('eligibility: completed + paid order is eligible', C::eligibility($st, $en, ['status' => 'completed'] + $or)['ok'] === true);
    $check('eligibility: unpaid order blocks', C::eligibility($st, $en, ['payment_status' => 'unpaid'] + $or)['ok'] === false);
    $check('eligibility: partially paid order blocks', C::eligibility($st, $en, ['payment_status' => 'partially_paid'] + $or)['ok'] === false);
    $check('eligibility: refunded payment blocks', C::eligibility($st, $en, ['payment_status' => 'refunded'] + $or)['ok'] === false);
    $check('eligibility: pending order blocks', C::eligibility($st, $en, ['status' => 'pending'] + $or)['ok'] === false);
    $check('eligibility: cancelled order blocks', C::eligibility($st, $en, ['status' => 'cancelled'] + $or)['ok'] === false);
    $check('eligibility: order of another learner blocks', C::eligibility($st, $en, ['student_id' => 6] + $or)['ok'] === false);
    $check('eligibility: missing order blocks', C::eligibility($st, $en, null)['ok'] === false);
    $check('eligibility: inactive / suspended learner blocks', C::eligibility(['status' => 'suspended'] + $st, $en, $or)['ok'] === false && C::eligibility(['status' => 'inactive'] + $st, $en, $or)['ok'] === false);
    $check('eligibility: learner without email blocks', C::eligibility(['email' => ' '] + $st, $en, $or)['ok'] === false && C::eligibility(['email' => null] + $st, $en, $or)['ok'] === false);
    $check('eligibility: pending / suspended / cancelled / completed enrolment blocks', !C::eligibility($st, ['status' => 'pending'] + $en, $or)['ok'] && !C::eligibility($st, ['status' => 'suspended'] + $en, $or)['ok']
        && !C::eligibility($st, ['status' => 'cancelled'] + $en, $or)['ok'] && !C::eligibility($st, ['status' => 'completed'] + $en, $or)['ok']);
    $check('eligibility: order-sourced enrolment whose order line is missing blocks', C::eligibility($st, ['order_item_id' => null] + $en, null)['ok'] === false);
    $adm = C::eligibility($st, ['order_item_id' => null, 'source' => 'admin'] + $en, null);
    $check('eligibility: staff-added active enrolment without an order is eligible and labelled', $adm['ok'] === true && str_contains($adm['message'], 'no order'));
    $check('eligibility: messages never contain the email address', !str_contains(json_encode([C::eligibility($st, $en, $or), $adm]), 'learner@'));

    // ------------------------------------------------------------------ identity
    $u = static fn (array $o = []): array => $o + ['id' => 41, 'username' => 'learner41', 'fullname' => 'A Learner', 'email' => 'Learner@Example.test ', 'suspended' => false, 'auth' => 'manual', 'confirmed' => true];
    $check('identity: existing, active, email matches (case and spaces ignored)', C::identity([$u()], 41, 'learner@example.test')['ok'] === true);
    $check('identity: no such Moodle user (missing user) blocks and says accounts are never created', ($r = C::identity([], 41, 'learner@example.test'))['ok'] === false && str_contains($r['message'], 'never creates'));
    $check('identity: not a list blocks', C::identity(['users' => []], 41, 'x@y.z')['ok'] === false && C::identity(null, 41, 'x@y.z')['ok'] === false && C::identity('[]', 41, 'x@y.z')['ok'] === false);
    $check('identity: two users for one id blocks', C::identity([$u(), $u()], 41, 'learner@example.test')['ok'] === false);
    $check('identity: a different user id blocks', C::identity([$u(['id' => 42])], 41, 'learner@example.test')['ok'] === false);
    $check('identity: suspended account blocks (never reactivated)', ($r = C::identity([$u(['suspended' => true])], 41, 'learner@example.test'))['ok'] === false && str_contains($r['message'], 'suspended'));
    $check('identity: suspended given as 1 / "1" blocks, 0 / "0" passes', !C::identity([$u(['suspended' => 1])], 41, 'learner@example.test')['ok'] && !C::identity([$u(['suspended' => '1'])], 41, 'learner@example.test')['ok']
        && C::identity([$u(['suspended' => 0])], 41, 'learner@example.test')['ok'] && C::identity([$u(['suspended' => '0'])], 41, 'learner@example.test')['ok']);
    $noSusp = $u();
    unset($noSusp['suspended']);
    $check('identity: suspended hidden from the service account = not verified', C::identity([$noSusp], 41, 'learner@example.test')['ok'] === false);
    $check('identity: odd suspended value = not verified', C::identity([$u(['suspended' => 'no'])], 41, 'learner@example.test')['ok'] === false);
    $noMail = $u();
    unset($noMail['email']);
    $check('identity: email hidden from the service account = not verified (never assumed to match)', ($r = C::identity([$noMail], 41, 'learner@example.test'))['ok'] === false && str_contains($r['message'], 'did not show'));
    $check('identity: empty email = not verified', C::identity([$u(['email' => ''])], 41, 'learner@example.test')['ok'] === false);
    $check('identity: email of someone else blocks', C::identity([$u(['email' => 'other@example.test'])], 41, 'learner@example.test')['ok'] === false);
    $check('identity: platform learner without email blocks', C::identity([$u()], 41, '')['ok'] === false && C::identity([$u()], 41, null)['ok'] === false);
    $check('identity: deleted / nologin / unconfirmed accounts block', !C::identity([$u(['deleted' => 1])], 41, 'learner@example.test')['ok']
        && !C::identity([$u(['auth' => 'nologin'])], 41, 'learner@example.test')['ok'] && !C::identity([$u(['confirmed' => false])], 41, 'learner@example.test')['ok']);
    $all = json_encode([C::identity([$u()], 41, 'learner@example.test'), C::identity([$u(['email' => 'other@example.test'])], 41, 'learner@example.test'), C::identity([$noMail], 41, 'learner@example.test')]);
    $check('identity: messages never contain an email address, username or name', !preg_match('/@|learner41|A Learner/', (string) $all));

    // ------------------------------------------------------------------ decision
    $p = static fn (string $id): array => C::check($id, $id, 'pass', 'ok');
    $check('decide: all mandatory checks pass = ready; info checks marked optional do not block',
        C::decide([$p('a'), $p('b'), C::check('m', 'm', 'info', 'x') + ['mandatory' => false]])['ready'] === true);
    $check('decide: a failed check blocks', C::decide([$p('a'), C::check('b', 'b', 'fail', 'no')])['ready'] === false);
    $check('decide: a skipped (unavailable) mandatory check blocks', ($d = C::decide([$p('a'), C::check('b', 'b', 'skip', 'not run')]))['ready'] === false && $d['blocking'][0]['id'] === 'b');
    $check('decide: an info check that is mandatory blocks; no checks = not ready', C::decide([C::check('b', 'b', 'info', 'x')])['ready'] === false && C::decide([])['ready'] === false);
    $check('required functions: course check, inspection, account read and the enrol function',
        C::REQUIRED_FUNCTIONS === ['core_course_get_courses_by_field', 'core_enrol_get_enrolled_users', 'core_user_get_users_by_field', 'enrol_manual_enrol_users']);

    // ------------------------------------------------------------------ failure explanation
    $amb = C::explainEnrolFailure(new E('No answer', E::TRANSPORT, true, null, null, 'timeout'));
    $check('explain: ambiguous failure = uncertain, never retried automatically', $amb['ambiguous'] === true && str_contains($amb['message'], 'never retried'));
    $ref = C::explainEnrolFailure(new E('Moodle refused the request (wsnoinstance).', E::REMOTE, false, 'wsnoinstance', 200));
    $check('explain: wsnoinstance = refused, nothing applied, manual method explained', $ref['ambiguous'] === false && str_contains($ref['message'], 'nothing was applied') && str_contains($ref['message'], 'manual enrolment method'));
    $check('explain: wsusercannotassign explained', str_contains(C::explainEnrolFailure(new E('x', E::REMOTE, false, 'wsusercannotassign', 200))['message'], 'role'));
    $check('explain: unknown code keeps Moodle\'s (already redacted) message and the code', str_contains(C::explainEnrolFailure(new E('Moodle refused the request (oddcode).', E::REMOTE, false, 'oddcode', 200))['message'], 'oddcode'));

    // ------------------------------------------------------------------ enrolOne
    $mk = static function (MoodleRawResponse $answer, ?array $allowed = null) {
        $t = new ScriptedTransport($answer);
        $c = new MoodleClient('https://lms.example.test', 'tok-SECRET-123', 5, $t, $allowed ?? [...MoodleClient::READ_FUNCTIONS, MoodleClient::ENROL_FUNCTION]);
        return [$c, $t];
    };
    $try = static function (callable $fn): ?E {
        try {
            $fn();
            return null;
        } catch (E $e) {
            return $e;
        }
    };

    // Stage L7 (decision D7): no atomic enrol function is available, so enrolOne() refuses EVERY request before
    // anything is sent — whatever the switch, the client or Moodle's answer would be. (The L5 send behaviour it
    // replaced is recorded in PHASE_L5_IMPLEMENTATION_REPORT.md; it is unreachable in this build.)
    $check('enrolOne (D7): no atomic enrol function is configured', MoodleClient::ATOMIC_ENROL_FUNCTION === null);
    [$c, $t] = $mk(new MoodleRawResponse(200, 'null', true));
    $e = $try(static fn () => $c->enrolOne(41, 7, 5, false));
    $check('enrolOne (D7): switch off = refused (atomic_function_required) before anything is sent', $e !== null && $e->kind === E::REFUSED && $e->reason === 'atomic_function_required' && $e->ambiguous === false && $t->bodies === []);
    [$c, $t] = $mk(new MoodleRawResponse(200, 'null', true));
    $e = $try(static fn () => $c->enrolOne(41, 7, 5, true));
    $check('enrolOne (D7): switch on, enrolment client, Moodle would confirm = still refused, nothing sent', $e !== null && $e->kind === E::REFUSED && $e->reason === 'atomic_function_required' && $e->ambiguous === false && $t->bodies === []);
    [$c, $t] = $mk(new MoodleRawResponse(200, 'null', true), MoodleClient::READ_FUNCTIONS);
    $e = $try(static fn () => $c->enrolOne(41, 7, 5, true));
    $check('enrolOne (D7): a read-only client refuses (nothing sent)', $e !== null && $e->kind === E::REFUSED && $t->bodies === []);
    $sent = 0;
    $refusedAll = true;
    foreach ([new MoodleRawResponse(200, '{"exception":"moodle_exception","errorcode":"wsnoinstance","message":"x"}', true), new MoodleRawResponse(0, null, true, 'Operation timed out', 5000, 28),
              new MoodleRawResponse(503, 'Service unavailable', true), new MoodleRawResponse(200, '[]', true)] as $answer) {
        [$c, $t] = $mk($answer);
        $e = $try(static fn () => $c->enrolOne(41, 7, 5, true));
        $sent += count($t->bodies);
        $refusedAll = $refusedAll && $e !== null && $e->reason === 'atomic_function_required' && $e->ambiguous === false;
    }
    $check('enrolOne (D7): refused for every scripted Moodle answer; never ambiguous, nothing sent', $refusedAll && $sent === 0);
    $check('enrolOne (D7): the refusal message names the decision and never the token', $e !== null && str_contains($e->getMessage(), 'D7') && !str_contains($e->getMessage(), 'tok-SECRET-123'));

    // call() still refuses every FORBIDDEN function, even on an enrolment client.
    [$c, $t] = $mk(new MoodleRawResponse(200, 'null', true));
    $refused = 0;
    foreach (MoodleClient::FORBIDDEN as $f) {
        $refused += $try(static fn () => $c->call($f, ['enrolments' => [['roleid' => 5, 'userid' => 41, 'courseid' => 7]]]))?->kind === E::REFUSED ? 1 : 0;
    }
    $check('call(): every forbidden function (create / update / delete users, enrol, unenrol) refused without sending', $refused === count(MoodleClient::FORBIDDEN) && $refused === 5 && $t->bodies === []);

    echo "\n" . ($fails === 0 ? "{$n} Moodle enrolment checks passed." : "{$fails} of {$n} Moodle enrolment checks FAILED.") . "\n";
    exit($fails === 0 ? 0 : 1);
}
