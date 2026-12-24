<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Config;
use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Dates;
use App\Helpers\SimplePdf;
use App\Helpers\Spreadsheet;

/**
 * Report exports: the same report the screen shows (same backend filters and scope), with every
 * table row — never truncated. CSV, Excel (.xlsx) and PDF. Each export is written to the activity
 * log ("reports.exported"), which is also where "Recent exports" comes from. Read-only otherwise.
 */
final class ReportExportService
{
    public const FORMATS = ['csv' => 'text/csv; charset=utf-8', 'xlsx' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'pdf' => 'application/pdf'];

    /** GET /api/reports/{type}/export?format= @return array{body: string, filename: string, mime: string} */
    public static function report(Request $request, string $type): array
    {
        $format = self::format($request);
        $c = ReportContext::for($request, $type);
        $report = ReportService::build($c, $type, true);
        $tables = [];
        foreach (ReportService::allTables($c, $type) as $def) {
            $tables[] = ['def' => $def, 'rows' => ReportService::allRows($def)];
        }
        $filters = self::filterText($c, $type);
        $rows = array_sum(array_map(static fn ($t) => count($t['rows']), $tables));
        $filename = self::filename($type, $format);
        $body = match ($format) {
            'pdf' => self::pdf($report, $tables, $filters),
            'xlsx' => Spreadsheet::xlsx(self::sheets($report, $tables, $filters)),
            default => Spreadsheet::csv(self::sheets($report, $tables, $filters)),
        };
        self::log($request, $report, $format, $filename, $rows, null);
        return ['body' => $body, 'filename' => $filename, 'mime' => self::FORMATS[$format]];
    }

    /** GET /api/reports/{type}/tables/{table}/export?format= — one table, every row. */
    public static function table(Request $request, string $type, string $tableId): array
    {
        $format = self::format($request);
        $c = ReportContext::for($request, $type);
        $def = ReportService::tableDef($c, $type, $tableId);
        $rows = ReportService::allRows($def);
        $report = ['type' => $type, 'title' => ReportService::TITLES[$type], 'period' => $c->period->label()];
        $filename = self::filename($type, $format, $tableId);
        $sheet = self::tableSheet($def, $rows);
        $body = match ($format) {
            'pdf' => self::pdf($report + ['kpis' => [], 'trend' => null, 'breakdowns' => [], 'previousPeriod' => null], [['def' => $def, 'rows' => $rows]], self::filterText($c, $type)),
            'xlsx' => Spreadsheet::xlsx([$sheet]),
            default => Spreadsheet::csv([$sheet]),
        };
        self::log($request, $report, $format, $filename, count($rows), $tableId);
        return ['body' => $body, 'filename' => $filename, 'mime' => self::FORMATS[$format]];
    }

    /** GET /api/reports/exports — the latest exports (staff see the team's; owners only their own). */
    public static function recent(Request $request): array
    {
        $own = in_array($request->user['role_slug'] ?? '', ['sales_agent', 'affiliate'], true);
        if (!$own && ReportContext::allowedTypes($request) === []) {
            throw HttpException::forbidden("You don't have permission to view reports.");
        }
        $rows = DB::all(
            "SELECT l.id, l.metadata, l.created_at, u.full_name FROM user_activity_logs l LEFT JOIN users u ON u.id = l.user_id
              WHERE l.action = 'reports.exported'" . ($own ? ' AND l.user_id = ?' : '') . ' ORDER BY l.id DESC LIMIT 8',
            $own ? [$request->userId()] : [],
        );
        return array_map(static function ($r) {
            $m = json_decode((string) $r['metadata'], true) ?: [];
            return [
                'id' => sprintf('EXP-%05d', (int) $r['id']),
                'type' => (string) ($m['type'] ?? ''), 'format' => (string) ($m['format'] ?? ''), 'filename' => (string) ($m['filename'] ?? ''),
                'rows' => (int) ($m['rows'] ?? 0), 'period' => (string) ($m['period'] ?? ''), 'table' => $m['table'] ?? null,
                'at' => AuthService::iso($r['created_at']), 'by' => $r['full_name'] ?? 'System', 'simulated' => false,
            ];
        }, $rows);
    }

    // ------------------------------------------------------------------ building

    private static function format(Request $request): string
    {
        $f = (string) ($request->query('format') ?? 'csv');
        if (!isset(self::FORMATS[$f])) {
            throw HttpException::validation(['format' => 'Choose CSV, Excel or PDF.']);
        }
        return $f;
    }

    private static function filename(string $type, string $format, ?string $table = null): string
    {
        return "{$type}-report" . ($table ? "-{$table}" : '') . '-' . Dates::today() . ".{$format}";
    }

    /** "Course: NEBOSH IGC · Status: Paid" for the export header. */
    private static function filterText(ReportContext $c, string $type): string
    {
        $parts = [];
        if ($c->courseId !== null) {
            $parts[] = 'Course: ' . DB::value('SELECT title FROM courses WHERE id = ?', [$c->courseId]);
        }
        if ($c->isStaff() && $c->affiliateId !== null) {
            $parts[] = 'Affiliate: ' . DB::value('SELECT u.full_name FROM affiliates a JOIN users u ON u.id = a.user_id WHERE a.id = ?', [$c->affiliateId]);
        }
        if ($c->isStaff() && $c->agentId !== null) {
            $parts[] = 'Sales agent: ' . DB::value('SELECT full_name FROM users WHERE id = ?', [$c->agentId]);
        }
        if ($c->status !== null) {
            $labels = array_column(ReportContext::statuses()[$type] ?? [], 'label', 'id');
            $parts[] = 'Status: ' . ($labels[$c->status] ?? $c->status);
        }
        if (!$c->isStaff()) {
            $parts[] = 'Your own records only';
        }
        return implode(' · ', $parts);
    }

    private static function sheets(array $report, array $tables, string $filters): array
    {
        $summary = [
            ["TST Partner — {$report['title']}"],
            ['Period', $report['period']],
            ['Compared with', $report['previousPeriod'] ?? 'No comparison'],
            ['Filters', $filters !== '' ? $filters : 'None'],
            ['Generated', self::now()->format('Y-m-d H:i')],
            [],
            ['Metric', 'Value', 'Previous period', 'Change %'],
        ];
        $bold = [0, 6];
        foreach ($report['kpis'] as $k) {
            $summary[] = [$k['label'], self::raw($k['value'], $k['format']), $k['previous'] === null ? null : self::raw($k['previous'], $k['format']), $k['change']];
        }
        foreach ($report['breakdowns'] as $b) {
            $summary[] = [];
            $bold[] = count($summary);
            $summary[] = [$b['title'], 'Value'];
            foreach ($b['items'] as $i) {
                $summary[] = [$i['label'], self::raw($i['value'], $b['format'])];
            }
        }
        $sheets = [['name' => 'Summary', 'rows' => $summary, 'bold' => $bold, 'money' => [1, 2]]];
        if (!empty($report['trend']['series'])) {
            $trend = [array_merge(['Period'], array_column($report['trend']['series'], 'label'))];
            foreach ($report['trend']['data'] as $d) {
                $trend[] = array_merge([$d['label']], array_map(static fn ($s) => self::raw($d[$s['key']] ?? 0, $report['trend']['format']), $report['trend']['series']));
            }
            $sheets[] = ['name' => 'Trend', 'rows' => $trend, 'bold' => [0], 'money' => range(1, count($report['trend']['series']))];
        }
        foreach ($tables as $t) {
            $sheets[] = self::tableSheet($t['def'], $t['rows']);
        }
        return $sheets;
    }

    private static function tableSheet(array $def, array $rows): array
    {
        $cols = self::exportColumns($def);
        $out = [array_column($cols, 'label')];
        $money = [];
        foreach ($cols as $i => $col) {
            if (($col['format'] ?? '') === 'currency') {
                $money[] = $i;
            }
        }
        foreach ($rows as $r) {
            $out[] = array_map(static fn ($col) => self::cellRaw($r[$col['key']] ?? null, $col['format'] ?? 'text'), $cols);
        }
        return ['name' => $def['title'], 'rows' => $out, 'bold' => [0], 'money' => $money];
    }

    /** Columns plus their "sub" detail columns (e.g. Channel → Partner). */
    private static function exportColumns(array $def): array
    {
        $cols = [];
        foreach ($def['columns'] as $col) {
            $cols[] = $col;
            if (isset($col['sub'])) {
                $cols[] = ['key' => $col['sub'], 'label' => "{$col['label']} (detail)"];
            }
        }
        return $cols;
    }

    private static function raw(mixed $v, string $format): int|float|string|null
    {
        return match ($format) {
            'currency' => round((float) $v, 2),
            'percent' => round((float) $v, 1),
            'number', 'points' => (int) $v,
            default => $v,
        };
    }

    private static function cellRaw(mixed $v, string $format): int|float|string|null
    {
        if ($v === null) {
            return null;
        }
        return match ($format) {
            'date' => Dates::dayOf(str_replace(['T', 'Z'], [' ', ''], (string) $v)),
            'status' => ucfirst((string) $v),
            default => self::raw($v, $format),
        };
    }

    private static function text(mixed $v, string $format): string
    {
        if ($v === null || $v === '') {
            return '—';
        }
        return match ($format) {
            'currency' => 'PKR ' . number_format((float) $v, 0),
            'points' => number_format((float) $v, 0) . ' pts',
            'percent' => number_format((float) $v, 1) . '%',
            'number' => number_format((float) $v, 0),
            'date' => (new \DateTimeImmutable(Dates::dayOf(str_replace(['T', 'Z'], [' ', ''], (string) $v))))->format('d M Y'),
            'status' => ucfirst((string) $v),
            default => (string) $v,
        };
    }

    private static function pdf(array $report, array $tables, string $filters): string
    {
        $pdf = new SimplePdf("TST Partner · {$report['title']} · {$report['period']}");
        $pdf->line('TST PARTNER · REPORT', 7.5, true, '0.45');
        $pdf->heading($report['title'], 18);
        $pdf->line($report['period'] . (!empty($report['previousPeriod']) ? "  ·  compared with {$report['previousPeriod']}" : ''), 9);
        if ($filters !== '') {
            $pdf->line("Filters: {$filters}", 8.5);
        }
        $pdf->line('Generated ' . self::now()->format('d M Y H:i'), 8, false, '0.5');
        $pdf->gap(6);
        if (!empty($report['kpis'])) {
            $pdf->cards(array_map(static fn ($k) => [
                $k['label'], self::text($k['value'], $k['format']),
                ($k['change'] === null ? '' : ($k['change'] > 0 ? '+' : '') . number_format((float) $k['change'], 1) . '% vs previous · ') . $k['hint'],
            ], $report['kpis']));
        }
        if (!empty($report['trend']['series'])) {
            $pdf->line($report['trend']['title'] . ' — ' . $report['trend']['description'], 10, true, '0');
            $keys = array_column($report['trend']['series'], 'key');
            $values = array_map(static fn ($d) => array_sum(array_map(static fn ($k) => (float) ($d[$k] ?? 0), $keys)), $report['trend']['data']);
            $fmt = $report['trend']['format'];
            $pdf->bars(array_column($report['trend']['data'], 'label'), $values, static fn ($v) => self::text($v, $fmt));
        }
        foreach ($report['breakdowns'] as $b) {
            $pdf->line($b['title'], 10, true, '0');
            $pdf->table(['Item', 'Value'], array_map(static fn ($i) => [$i['label'], self::text($i['value'], $b['format'])], $b['items']), [false, true]);
        }
        foreach ($tables as $t) {
            $cols = self::exportColumns($t['def']);
            $pdf->line($t['def']['title'] . ' (' . count($t['rows']) . ' rows)', 10, true, '0');
            $pdf->table(
                array_column($cols, 'label'),
                array_map(static fn ($r) => array_map(static fn ($col) => self::text($r[$col['key']] ?? null, $col['format'] ?? 'text'), $cols), $t['rows']),
                array_map(static fn ($col) => ($col['align'] ?? '') === 'right', $cols),
            );
        }
        return $pdf->output();
    }

    private static function now(): \DateTimeImmutable
    {
        return new \DateTimeImmutable('now', new \DateTimeZone((string) Config::get('app.timezone', 'Asia/Karachi')));
    }

    private static function log(Request $request, array $report, string $format, string $filename, int $rows, ?string $table): void
    {
        ActivityLogger::log(
            $request,
            'reports.exported',
            sprintf('Exported %s%s as %s (%d rows)', $report['title'], $table ? " ({$table})" : '', strtoupper($format), $rows),
            null,
            ['type' => $report['type'], 'format' => $format, 'filename' => $filename, 'rows' => $rows, 'period' => $report['period'], 'table' => $table],
        );
    }
}
