<?php

namespace App\Services\Gst;

use ZipArchive;

/**
 * Pure-PHP OOXML XLSX writer for the GSTR-1 Offline Tool workbook.
 *
 * Produces a 21-worksheet workbook (`Help Instruction` + the 20 data sheets in
 * official V2.2 order) using only `ZipArchive` + XML — no phpspreadsheet.
 *
 * Layout per sheet (verified against the official template):
 *   row 1   : title (row1_extra may add B/E labels)
 *   row 2   : summary labels
 *   row 3   : plain numeric summary totals (no formulas)
 *   row 4   : headers  (ht=42, frozen pane below)
 *   row 5+  : data
 *
 * Strings go into xl/sharedStrings.xml (t="s"). Dates are numeric Excel serials
 * with the custom numFmtId 164 (`dd-mmm-yyyy`). Money is numeric.
 */
class Gstr1ExcelWriter
{
    const DATE_FMT_ID = 164;
    const MONEY_FMT_ID = 4; // built-in #,##0.00

    /**
     * Write the built workbook to a file.
     *
     * @param array $built  the `excel` half of Gstr1Service::build() output:
     *                      ['rows'=>[sheet=>[positional rows]], 'summary_values'=>[sheet=>[col=>num]], 'help_lines'=>[...]]
     * @param string $path  destination .xlsx path
     * @return void
     */
    public function writeToFile(array $built, string $path): void
    {
        $sheetsOrder = $this->sheetOrder();
        $rows = $built['rows'] ?? [];
        $summaryValues = $built['summary_values'] ?? [];
        $configSheets = config('gstr1.sheets');

        // ---- gather shared strings across every sheet ---------------------
        $sharedStrings = [];
        $stringIndex = function (&$store, string $s): int {
            if (! isset($store[$s])) {
                $store[$s] = count($store);
            }
            return $store[$s];
        };

        $sheetXml = [];
        foreach ($sheetsOrder as $sheetIdx => $sheetName) {
            $isHelp = $sheetName === 'Help Instruction';
            $sheetDef = $isHelp ? null : ($configSheets[$sheetName] ?? null);

            $sheetRows = $rows[$sheetName] ?? [];
            $sheetSummary = $summaryValues[$sheetName] ?? [];
            if (! is_array($sheetSummary)) {
                $sheetSummary = [];
            }

            $xml = $this->renderSheet($sheetName, $sheetIdx + 1, $sheetRows, $sheetSummary, $sheetDef, $isHelp, $built['help_lines'] ?? [], $stringIndex, $sharedStrings);
            $sheetXml[] = $xml;
        }

        $sharedStringsXml = $this->sharedStringsXml($sharedStrings);
        $stylesXml = $this->stylesXml();

        $zip = new ZipArchive();
        if ($zip->open($path, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
            throw new \RuntimeException("Could not open zip archive for writing: {$path}");
        }

        $zip->addFromString('[Content_Types].xml', $this->contentTypesXml(count($sheetsOrder)));
        $zip->addFromString('_rels/.rels', $this->relsXml());
        $zip->addFromString('xl/workbook.xml', $this->workbookXml($sheetsOrder));
        $zip->addFromString('xl/_rels/workbook.xml.rels', $this->workbookRelsXml(count($sheetsOrder)));
        $zip->addFromString('xl/styles.xml', $stylesXml);
        $zip->addFromString('xl/sharedStrings.xml', $sharedStringsXml);
        foreach ($sheetXml as $i => $xml) {
            $zip->addFromString('xl/worksheets/sheet' . ($i + 1) . '.xml', $xml);
        }

        $zip->close();
    }

    /** Return a downloadable XLSX as a string (handy for tests). */
    public function writeToString(array $built): string
    {
        $tmp = tempnam(sys_get_temp_dir(), 'gstr1_') . '.xlsx';
        $this->writeToFile($built, $tmp);
        $content = file_get_contents($tmp);
        @unlink($tmp);
        return $content ?? '';
    }

    /* ====================================================================
     *  Sheet rendering
     * ==================================================================== */

    protected function renderSheet(
        string $name,
        int $sheetId,
        array $rows,
        array $summaryValues,
        ?array $sheetDef,
        bool $isHelp,
        array $helpLines,
        callable $stringIndex,
        array &$sharedStrings
    ): string {
        $nc = $isHelp ? 1 : (count($sheetDef['headers'] ?? []) ?: 1);
        $dataStart = 5;
        $lastRow = 4 + count($rows);

        $out = [];
        $out[] = '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xml:space="preserve">';
        $out[] = '<dimension ref="A1:' . $this->colLetter($nc) . $lastRow . '"/>';
        $out[] = '<sheetViews><sheetView workbookViewId="0"><pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>';
        $out[] = '<sheetFormatPr defaultRowHeight="15"/>';
        $out[] = '<cols>' . $this->colsXml($nc, $isHelp) . '</cols>';
        $out[] = '<sheetData>';

        // Row 1: title.
        $out[] = $this->rowXml(1, false, [
            ['A' => [$this->strCell($isHelp ? 'Help Instructions' : ($sheetDef['title'] ?? $name)), 5]],
        ], $stringIndex, $sharedStrings);

        // Row 2: summary labels.
        if ($isHelp) {
            $out[] = $this->rowXml(2, false, [], $stringIndex, $sharedStrings);
        } else {
            $cells = [];
            foreach ($sheetDef['summary'] ?? [] as $col => $label) {
                $cells[$col] = [$this->strCell($label), 4];
            }
            $out[] = $this->rowXml(2, false, [$cells], $stringIndex, $sharedStrings);
        }

        // Row 3: summary totals (plain numbers).
        if ($isHelp) {
            $out[] = $this->rowXml(3, false, [], $stringIndex, $sharedStrings);
        } else {
            $cells = [];
            foreach ($sheetDef['summary_cols'] ?? [] as $col) {
                $val = $summaryValues[$col] ?? 0;
                $cells[$col] = [$this->numCell($val), 3];
            }
            $out[] = $this->rowXml(3, false, [$cells], $stringIndex, $sharedStrings);
        }

        // Row 4: headers.
        if ($isHelp) {
            $out[] = $this->rowXml(4, true, [], $stringIndex, $sharedStrings);
        } else {
            $cells = [];
            foreach ($sheetDef['headers'] as $i => $h) {
                $cells[$this->colLetter($i + 1)] = [$this->strCell($h), 4];
            }
            $out[] = $this->rowXml(4, true, [$cells], $stringIndex, $sharedStrings);
        }

        // Data rows from row 5.
        $r = $dataStart;
        $dateCols = $sheetDef ? ($sheetDef['date_cols'] ?? []) : [];
        foreach ($rows as $row) {
            $cells = [];
            foreach ($row as $ci => $value) {
                $col = $this->colLetter($ci + 1);
                $typed = $this->formatCellValue($value, in_array($col, $dateCols, true));
                $style = in_array($col, $dateCols, true)
                    ? 1
                    : ($typed[0] === 'n' ? 2 : 0);
                $cells[$col] = [$typed, $style];
            }
            $out[] = $this->rowXml($r, false, [$cells], $stringIndex, $sharedStrings);
            $r++;
        }

        $out[] = '</sheetData>';
        $out[] = '</worksheet>';

        return implode("\n", $out);
    }

    protected function strCell(string $s): array
    {
        return ['s', $this->stripControl($s)];
    }

    protected function numCell($v): array
    {
        return ['n', $v];
    }

    protected function colsXml(int $nc, bool $isHelp): string
    {
        $out = [];
        for ($i = 1; $i <= $nc; $i++) {
            $width = $isHelp && $i === 1 ? 120 : 16;
            $out[] = '<col min="' . $i . '" max="' . $i . '" width="' . $width . '" customWidth="1"/>';
        }
        return implode('', $out);
    }

    /**
     * Build a `<row>` element.
     *
     * $cells: [colLetter => [value, styleIndex]] — value already pre-typed by
     * formatCellValue into ['t'=>'s'|'n'|null, 'v'=>...].
     */
    protected function rowXml(int $r, bool $customHeight, array $cellsSpec, callable $stringIndex, array &$sharedStrings): string
    {
        $attrs = 'r="' . $r . '"';
        if ($customHeight) {
            $attrs .= ' ht="42" customHeight="1"';
        }
        $out = '<row ' . $attrs . '>';
        foreach ($cellsSpec[0] ?? [] as $col => $spec) {
            [$value, $style] = $spec;
            $cell = $this->cellXml($col, $value, $style, $stringIndex, $sharedStrings);
            if ($cell !== '') {
                $out .= $cell;
            }
        }
        $out .= '</row>';
        return $out;
    }

    /**
     * $value: [type, raw] where type is 's' (string), 'n' (numeric), null (empty).
     */
    protected function cellXml(string $col, array $value, int $style, callable $stringIndex, array &$sharedStrings): string
    {
        [$type, $raw] = $value;
        if ($type === null) {
            return '';
        }
        $attr = 'r="' . $col . '" s="' . $style . '"';
        if ($type === 's') {
            $idx = $stringIndex($sharedStrings, (string) $raw);
            $attr .= ' t="s"';
            $v = '<v>' . $idx . '</v>';
        } else {
            $v = '<v>' . htmlspecialchars((string) $raw, ENT_XML1 | ENT_QUOTES, 'UTF-8') . '</v>';
        }
        return '<c ' . $attr . '>' . $v . '</c>';
    }

    protected function formatCellValue($value, bool $isDate): array
    {
        if ($value === null || $value === '') {
            return [null, null];
        }
        if ($isDate && is_string($value) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $value)) {
            [$y, $m, $d] = explode('-', $value, 3);
            $serial = (gmmktime(0, 0, 0, (int) $m, (int) $d, (int) $y) - gmmktime(0, 0, 0, 12, 30, 1899)) / 86400;
            return ['n', (int) round($serial)];
        }
        if (is_int($value)) {
            return ['n', $value];
        }
        if (is_float($value)) {
            $rounded = round($value, 2);
            $text = rtrim(rtrim(number_format($rounded, 4, '.', ''), '0'), '.');
            if ($text === '' || $text === '-0') {
                $text = '0';
            }
            return ['n', $text];
        }
        // numeric string that looks like money/int
        if (is_string($value) && preg_match('/^-?\d+(\.\d+)?$/', $value)) {
            return ['n', $value];
        }
        return ['s', $this->stripControl((string) $value)];
    }

    protected function stripControl(string $s): string
    {
        return preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F]/u', '', $s);
    }

    /* ====================================================================
     *  Shared strings
     * ==================================================================== */

    protected function sharedStringsXml(array $store): string
    {
        $count = count($store);
        $out = ['<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="' . $count . '" uniqueCount="' . $count . '" xml:space="preserve">'];
        foreach ($store as $s => $idx) {
            $out[] = '<si><t xml:space="preserve">' . htmlspecialchars($s, ENT_XML1 | ENT_QUOTES, 'UTF-8') . '</t></si>';
        }
        $out[] = '</sst>';
        return implode('', $out);
    }

    /* ====================================================================
     *  Styles
     * ==================================================================== */

    protected function stylesXml(): string
    {
        $cellXfs = [
            '0' => ['numFmtId' => 0, 'applyNumberFormat' => false],
            '1' => ['numFmtId' => self::DATE_FMT_ID, 'applyNumberFormat' => true],
            '2' => ['numFmtId' => self::MONEY_FMT_ID, 'applyNumberFormat' => true],
            '3' => ['numFmtId' => self::MONEY_FMT_ID, 'applyNumberFormat' => true],
            '4' => ['fontId' => 1, 'alignment' => true],                      // header bold wrap
            '5' => ['fontId' => 1],                                           // title bold
            '6' => ['alignment' => true],                                     // help wrap
        ];
        $xfXml = [];
        foreach ($cellXfs as $i => $xf) {
            $attrs = 'xfId="0"';
            if (! empty($xf['numFmtId'])) {
                $attrs .= ' numFmtId="' . $xf['numFmtId'] . '" applyNumberFormat="1"';
            }
            if (! empty($xf['fontId'])) {
                $attrs .= ' fontId="' . $xf['fontId'] . '" applyFont="1"';
            }
            $inner = '';
            if (! empty($xf['alignment'])) {
                $inner = '<alignment wrapText="1" vertical="top"/>';
            }
            $xfXml[] = '<xf ' . $attrs . '>' . $inner . '</xf>';
        }

        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' .
            '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" mc:Ignorable="x14ac" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:x14ac="http://schemas.microsoft.com/office/spreadsheetml/2009/9/ac">' .
            '<numFmts count="1"><numFmt numFmtId="164" formatCode="dd-mmm-yyyy"/></numFmts>' .
            '<fonts count="2">' .
            '<font><sz val="11"/><color theme="1"/><name val="Calri"/><family val="2"/></font>' .
            '<font><b/><sz val="11"/><color theme="1"/><name val="Calri"/><family val="2"/></font>' .
            '</fonts>' .
            '<fills count="3">' .
            '<fill><patternFill patternType="none"/></fill>' .
            '<fill><patternFill patternType="gray125"/></fill>' .
            '<fill><patternFill patternType="solid"><fgColor rgb="FFF2F2F2"/></patternFill></fill>' .
            '</fills>' .
            '<borders count="1"><border/></borders>' .
            '<cellStyleXfs count="1"><xf xfId="0"/></cellStyleXfs>' .
            '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' .
            '<cellXfs count="' . count($cellXfs) . '">' . implode('', $xfXml) . '</cellXfs>' .
            '<dxfs count="0"/>' .
            '</styleSheet>';
    }

    /* ====================================================================
     *  Package parts
     * ==================================================================== */

    protected function sheetOrder(): array
    {
        return array_merge(['Help Instruction'], array_keys(config('gstr1.sheets')));
    }

    protected function contentTypesXml(int $sheetCount): string
    {
        $overrides = [
            '/xl/workbook.xml' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml',
            '/xl/styles.xml' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml',
            '/xl/sharedStrings.xml' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml',
        ];
        for ($i = 1; $i <= $sheetCount; $i++) {
            $overrides['/xl/worksheets/sheet' . $i . '.xml'] = 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml';
        }
        $o = '';
        foreach ($overrides as $part => $ct) {
            $o .= '<Override PartName="' . $part . '" ContentType="' . $ct . '"/>';
        }
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' .
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' .
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' .
            '<Default Extension="xml" ContentType="application/xml"/>' .
            $o .
            '</Types>';
    }

    protected function relsXml(): string
    {
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' .
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' .
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' .
            '</Relationships>';
    }

    protected function workbookXml(array $sheetsOrder): string
    {
        $o = '';
        foreach ($sheetsOrder as $i => $name) {
            $sheetId = $i + 1;
            $o .= '<sheet name="' . htmlspecialchars($name, ENT_XML1 | ENT_QUOTES, 'UTF-8') . '" sheetId="' . $sheetId . '" r:id="rId' . $sheetId . '"/>';
        }
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' .
            '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' .
            '<sheets>' . $o . '</sheets>' .
            '</workbook>';
    }

    protected function workbookRelsXml(int $sheetCount): string
    {
        $o = '';
        for ($i = 1; $i <= $sheetCount; $i++) {
            $o .= '<Relationship Id="rId' . $i . '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' . $i . '.xml"/>';
        }
        $o .= '<Relationship Id="rId' . ($sheetCount + 1) . '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>';
        $o .= '<Relationship Id="rId' . ($sheetCount + 2) . '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>';
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' .
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' .
            $o .
            '</Relationships>';
    }

    protected function colLetter(int $n): string
    {
        $s = '';
        while ($n > 0) {
            $n--;
            $s = chr(65 + ($n % 26)) . $s;
            $n = (int) ($n / 26);
        }
        return $s;
    }
}
