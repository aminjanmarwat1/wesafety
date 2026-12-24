<?php

declare(strict_types=1);

namespace App\Helpers;

/**
 * CSV and XLSX writers for report exports — no extensions or libraries needed (the XLSX is a
 * minimal SpreadsheetML workbook in an uncompressed ZIP, which Excel / LibreOffice / Sheets open).
 *
 * A sheet is ['name' => string, 'rows' => list<list<scalar|null>>, 'bold' => list<int> row
 * indexes, 'money' => list<int> column indexes shown as #,##0.00].
 */
final class Spreadsheet
{
    /** All sheets one after another, separated by a blank line (CSV has no sheets). */
    public static function csv(array $sheets): string
    {
        $h = fopen('php://temp', 'w+');
        fwrite($h, "\xEF\xBB\xBF"); // UTF-8 BOM so Excel shows non-ASCII names correctly
        foreach ($sheets as $i => $sheet) {
            if ($i > 0) {
                fwrite($h, "\r\n");
            }
            foreach ($sheet['rows'] as $row) {
                fputcsv($h, array_map(self::csvCell(...), $row), ',', '"', '');
            }
        }
        rewind($h);
        $out = (string) stream_get_contents($h);
        fclose($h);
        return $out;
    }

    /** A text cell that starts like a formula is prefixed so spreadsheets don't execute it. */
    private static function csvCell(mixed $v): string
    {
        if ($v === null) {
            return '';
        }
        if (is_int($v) || is_float($v)) {
            return is_float($v) ? number_format($v, 2, '.', '') : (string) $v;
        }
        $s = (string) $v;
        return $s !== '' && in_array($s[0], ['=', '+', '-', '@', "\t", "\r"], true) && !is_numeric($s) ? "'" . $s : $s;
    }

    public static function xlsx(array $sheets): string
    {
        $names = [];
        foreach ($sheets as $i => $sheet) {
            $name = mb_substr(trim(preg_replace('/[\[\]:*?\/\\\\]/', ' ', (string) $sheet['name'])) ?: 'Sheet', 0, 31);
            while (in_array(mb_strtolower($name), array_map('mb_strtolower', $names), true)) {
                $name = mb_substr($name, 0, 28) . ' ' . ($i + 1);
            }
            $names[] = $name;
        }
        $n = count($sheets);
        $files = [];
        $files['[Content_Types].xml'] = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            . '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            . '<Default Extension="xml" ContentType="application/xml"/>'
            . '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            . '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
            . implode('', array_map(static fn ($i) => "<Override PartName=\"/xl/worksheets/sheet{$i}.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/>", range(1, $n)))
            . '</Types>';
        $files['_rels/.rels'] = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            . '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
            . '</Relationships>';
        $files['xl/workbook.xml'] = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
            . implode('', array_map(static fn ($i) => '<sheet name="' . self::xml($names[$i - 1]) . "\" sheetId=\"{$i}\" r:id=\"rId{$i}\"/>", range(1, $n)))
            . '</sheets></workbook>';
        $files['xl/_rels/workbook.xml.rels'] = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            . implode('', array_map(static fn ($i) => "<Relationship Id=\"rId{$i}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet{$i}.xml\"/>", range(1, $n)))
            . '<Relationship Id="rId' . ($n + 1) . '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
            . '</Relationships>';
        $files['xl/styles.xml'] = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            . '<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/></numFmts>'
            . '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
            . '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
            . '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
            . '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
            . '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
            . '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
            . '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>'
            . '</styleSheet>';
        foreach ($sheets as $i => $sheet) {
            $files['xl/worksheets/sheet' . ($i + 1) . '.xml'] = self::sheetXml($sheet);
        }
        return self::zip($files);
    }

    private static function sheetXml(array $sheet): string
    {
        $bold = array_flip($sheet['bold'] ?? []);
        $money = array_flip($sheet['money'] ?? []);
        $xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>';
        foreach ($sheet['rows'] as $r => $row) {
            $xml .= '<row r="' . ($r + 1) . '">';
            foreach (array_values($row) as $c => $v) {
                if ($v === null || $v === '') {
                    continue;
                }
                $ref = self::col($c) . ($r + 1);
                if (is_int($v) || is_float($v)) {
                    $style = isset($bold[$r]) ? ' s="1"' : (isset($money[$c]) && is_float($v) ? ' s="2"' : '');
                    $xml .= "<c r=\"{$ref}\"{$style}><v>" . (is_float($v) ? number_format($v, 2, '.', '') : $v) . '</v></c>';
                } else {
                    $style = isset($bold[$r]) ? ' s="1"' : '';
                    $xml .= "<c r=\"{$ref}\" t=\"inlineStr\"{$style}><is><t xml:space=\"preserve\">" . self::xml((string) $v) . '</t></is></c>';
                }
            }
            $xml .= '</row>';
        }
        return $xml . '</sheetData></worksheet>';
    }

    private static function col(int $i): string
    {
        $s = '';
        for ($i++; $i > 0; $i = intdiv($i - 1, 26)) {
            $s = chr(65 + ($i - 1) % 26) . $s;
        }
        return $s;
    }

    private static function xml(string $s): string
    {
        $s = (string) preg_replace('/[^\x{9}\x{A}\x{D}\x{20}-\x{D7FF}\x{E000}-\x{FFFD}]/u', '', $s);
        return htmlspecialchars($s, ENT_XML1 | ENT_QUOTES, 'UTF-8');
    }

    /** An uncompressed ("stored") ZIP archive. @param array<string, string> $files */
    private static function zip(array $files): string
    {
        $t = getdate();
        $time = ($t['hours'] << 11) | ($t['minutes'] << 5) | intdiv($t['seconds'], 2);
        $date = (max(0, $t['year'] - 1980) << 9) | ($t['mon'] << 5) | $t['mday'];
        $data = '';
        $central = '';
        foreach ($files as $name => $content) {
            $crc = crc32($content);
            $size = strlen($content);
            $offset = strlen($data);
            $data .= pack('VvvvvvVVVvv', 0x04034b50, 20, 0x0800, 0, $time, $date, $crc, $size, $size, strlen($name), 0) . $name . $content;
            $central .= pack('VvvvvvvVVVvvvvvVV', 0x02014b50, 20, 20, 0x0800, 0, $time, $date, $crc, $size, $size, strlen($name), 0, 0, 0, 0, 0, $offset) . $name;
        }
        return $data . $central . pack('VvvvvVVv', 0x06054b50, 0, 0, count($files), count($files), strlen($central), strlen($data), 0);
    }
}
