<?php

declare(strict_types=1);

namespace App\Helpers;

/**
 * A small PDF writer for report exports (no library): A4 landscape pages with headings, text,
 * a bar chart and tables that break across pages (the header row repeats). Uses the built-in
 * Helvetica fonts with WinAnsi encoding, so text is converted from UTF-8 to Windows-1252.
 */
final class SimplePdf
{
    private const W = 842.0;
    private const H = 595.0;
    private const M = 36.0;

    /** @var list<string> */
    private array $pages = [];
    private string $buf = '';
    private float $y;

    public function __construct(private readonly string $footer = '')
    {
        $this->y = self::H - self::M;
    }

    public function heading(string $text, float $size = 15): void
    {
        $this->ensure($size + 10);
        $this->text(self::M, $this->y - $size, $size, $text, true);
        $this->y -= $size + 8;
    }

    public function line(string $text, float $size = 9, bool $bold = false, string $color = '0.25'): void
    {
        $this->ensure($size + 5);
        $this->buf .= "{$color} g\n";
        $this->text(self::M, $this->y - $size, $size, self::fit($text, self::W - 2 * self::M, $size), $bold);
        $this->buf .= "0 g\n";
        $this->y -= $size + 5;
    }

    public function gap(float $h = 8): void
    {
        $this->y -= $h;
    }

    /** Key figures as a grid of boxes (label / value / note). @param list<array{0: string, 1: string, 2: string}> $cards */
    public function cards(array $cards): void
    {
        $perRow = 4;
        $gap = 10;
        $w = (self::W - 2 * self::M - ($perRow - 1) * $gap) / $perRow;
        foreach (array_chunk($cards, $perRow) as $row) {
            $this->ensure(50);
            foreach ($row as $i => [$label, $value, $note]) {
                $x = self::M + $i * ($w + $gap);
                $this->buf .= sprintf("0.85 G 0.5 w %.2F %.2F %.2F %.2F re S 0 G\n", $x, $this->y - 44, $w, 44);
                $this->buf .= "0.4 g\n";
                $this->text($x + 8, $this->y - 13, 7.5, self::fit($label, $w - 16, 7.5), false);
                $this->buf .= "0 g\n";
                $this->text($x + 8, $this->y - 28, 12, self::fit($value, $w - 16, 12), true);
                $this->buf .= "0.45 g\n";
                $this->text($x + 8, $this->y - 39, 6.5, self::fit($note, $w - 16, 6.5), false);
                $this->buf .= "0 g\n";
            }
            $this->y -= 44 + $gap;
        }
    }

    /** A simple bar chart (one bar per bucket). @param list<string> $labels @param list<float> $values */
    public function bars(array $labels, array $values, callable $format): void
    {
        $h = 120.0;
        $this->ensure($h + 30);
        $n = max(1, count($values));
        $max = max(1.0, ...array_map('floatval', $values ?: [0]));
        $areaW = self::W - 2 * self::M - 60;
        $slot = $areaW / $n;
        $bw = max(1.5, $slot * 0.7);
        $top = $this->y - 4;
        $base = $top - $h;
        $this->buf .= "0.4 g\n";
        $this->text(self::M, $top - 7, 7, $format($max), false);
        $this->text(self::M, $base, 7, $format(0), false);
        $this->buf .= sprintf("0.85 G 0.5 w %.2F %.2F m %.2F %.2F l S 0 G\n", self::M + 60, $base, self::W - self::M, $base);
        $this->buf .= "0.16 0.38 0.85 rg\n";
        foreach ($values as $i => $v) {
            $bh = $h * ((float) $v / $max);
            if ($bh > 0) {
                $this->buf .= sprintf("%.2F %.2F %.2F %.2F re f\n", self::M + 60 + $i * $slot + ($slot - $bw) / 2, $base, $bw, max(0.5, $bh));
            }
        }
        $this->buf .= "0.4 g\n";
        $step = max(1, (int) ceil($n / 12));
        foreach ($labels as $i => $label) {
            if ($i % $step === 0) {
                $this->text(self::M + 60 + $i * $slot, $base - 10, 6.5, $label, false);
            }
        }
        $this->buf .= "0 g\n";
        $this->y = $base - 22;
    }

    /**
     * @param list<string> $headers
     * @param list<list<string>> $rows already formatted text
     * @param list<bool> $right right-align column
     */
    public function table(array $headers, array $rows, array $right = []): void
    {
        $size = 7.5;
        $rowH = 12.0;
        $avail = self::W - 2 * self::M;
        // Column widths from content length (capped), scaled to the page width.
        $want = [];
        foreach ($headers as $i => $h) {
            $len = self::width($h, $size);
            foreach (array_slice($rows, 0, 200) as $r) {
                $len = max($len, self::width((string) ($r[$i] ?? ''), $size));
            }
            $want[] = min(max($len + 10, 40), 220);
        }
        $scale = $avail / max(1, array_sum($want));
        $widths = array_map(static fn ($w) => $w * $scale, $want);
        $header = function () use ($headers, $widths, $right, $size, $rowH): void {
            $this->ensure($rowH * 2);
            $x = self::M;
            $this->buf .= sprintf("0.95 g %.2F %.2F %.2F %.2F re f 0 g\n", self::M, $this->y - $rowH, self::W - 2 * self::M, $rowH);
            foreach ($headers as $i => $h) {
                $this->cell($x, $widths[$i], $h, $size, true, $right[$i] ?? false);
                $x += $widths[$i];
            }
            $this->y -= $rowH;
        };
        $header();
        if (!$rows) {
            $this->line('No records match these filters.', 8);
            return;
        }
        foreach ($rows as $r) {
            if ($this->y - $rowH < self::M + 14) {
                $this->newPage();
                $header();
            }
            $x = self::M;
            foreach ($headers as $i => $_) {
                $this->cell($x, $widths[$i], (string) ($r[$i] ?? ''), $size, false, $right[$i] ?? false);
                $x += $widths[$i];
            }
            $this->buf .= sprintf("0.9 G 0.3 w %.2F %.2F m %.2F %.2F l S 0 G\n", self::M, $this->y - $rowH, self::W - self::M, $this->y - $rowH);
            $this->y -= $rowH;
        }
        $this->y -= 6;
    }

    public function output(): string
    {
        $pages = [...$this->pages, $this->buf];
        $count = count($pages);
        $objects = [];
        $objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
        $kids = [];
        $objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
        $objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
        $next = 5;
        foreach ($pages as $i => $content) {
            $footer = sprintf("0.5 g BT /F1 7 Tf %.2F %.2F Td (%s) Tj ET\n", self::M, self::M - 16, self::esc(trim($this->footer . '  ·  Page ' . ($i + 1) . " of {$count}", ' ·')));
            $stream = $content . $footer;
            $pageId = $next++;
            $contentId = $next++;
            $kids[] = "{$pageId} 0 R";
            $objects[$pageId] = sprintf('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %.0F %.0F] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents %d 0 R >>', self::W, self::H, $contentId);
            $objects[$contentId] = '<< /Length ' . strlen($stream) . " >>\nstream\n{$stream}endstream";
        }
        $objects[2] = '<< /Type /Pages /Kids [' . implode(' ', $kids) . "] /Count {$count} >>";
        ksort($objects);
        $out = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
        $offsets = [];
        foreach ($objects as $id => $body) {
            $offsets[$id] = strlen($out);
            $out .= "{$id} 0 obj\n{$body}\nendobj\n";
        }
        $xref = strlen($out);
        $out .= 'xref' . "\n0 " . (count($objects) + 1) . "\n0000000000 65535 f \n";
        foreach ($offsets as $off) {
            $out .= sprintf("%010d 00000 n \n", $off);
        }
        return $out . 'trailer << /Size ' . (count($objects) + 1) . " /Root 1 0 R >>\nstartxref\n{$xref}\n%%EOF\n";
    }

    // ------------------------------------------------------------------ internals

    private function ensure(float $h): void
    {
        if ($this->y - $h < self::M + 14) {
            $this->newPage();
        }
    }

    private function newPage(): void
    {
        $this->pages[] = $this->buf;
        $this->buf = '';
        $this->y = self::H - self::M;
    }

    private function cell(float $x, float $w, string $text, float $size, bool $bold, bool $right): void
    {
        $text = self::fit($text, $w - 8, $size);
        $tx = $right ? $x + $w - 4 - self::width($text, $size) : $x + 4;
        $this->text($tx, $this->y - 8.5, $size, $text, $bold);
    }

    private function text(float $x, float $y, float $size, string $s, bool $bold): void
    {
        $this->buf .= sprintf("BT /%s %.1F Tf %.2F %.2F Td (%s) Tj ET\n", $bold ? 'F2' : 'F1', $size, $x, $y, self::esc($s));
    }

    private static function win(string $s): string
    {
        return (string) mb_convert_encoding($s, 'Windows-1252', 'UTF-8');
    }

    private static function esc(string $s): string
    {
        return str_replace(['\\', '(', ')', "\r", "\n"], ['\\\\', '\\(', '\\)', ' ', ' '], self::win($s));
    }

    /** Approximate Helvetica width (wide for capitals and digits). */
    private static function width(string $s, float $size): float
    {
        $w = 0.0;
        foreach (str_split(self::win($s)) as $ch) {
            $w += match (true) {
                ctype_upper($ch), ctype_digit($ch) => 0.62,
                $ch === ' ' || $ch === '.' || $ch === ',' || $ch === 'i' || $ch === 'l' => 0.3,
                default => 0.52,
            };
        }
        return $w * $size;
    }

    private static function fit(string $s, float $max, float $size): string
    {
        if (self::width($s, $size) <= $max) {
            return $s;
        }
        while ($s !== '' && self::width($s . '...', $size) > $max) {
            $s = mb_substr($s, 0, -1);
        }
        return $s . '...';
    }
}
