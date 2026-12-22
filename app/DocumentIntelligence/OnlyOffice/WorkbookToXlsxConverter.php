<?php

namespace App\DocumentIntelligence\OnlyOffice;

use RuntimeException;
use ZipArchive;

/**
 * Generates a valid Office Open XML (.xlsx) binary from either:
 *  - a Univer IWorkbookData JSON snapshot, or
 *  - legacy columns_schema + rows array, or
 *  - a clean blank starter sheet.
 */
class WorkbookToXlsxConverter
{
    /**
     * @param  array<string, mixed>|null  $workbookData
     * @param  array<int, array<string, mixed>>  $columnsSchema
     * @param  array<int, array<string, mixed>>  $rows
     */
    public function convert(
        ?array $workbookData,
        array $columnsSchema = [],
        array $rows = [],
        string $title = 'Sheet 1',
    ): string {
        $sheets = $this->normalizeSheets($workbookData, $columnsSchema, $rows, $title);

        $tmpFile = tempnam(sys_get_temp_dir(), 'stt_wb2xlsx_');
        if ($tmpFile === false) {
            throw new RuntimeException('Unable to allocate temporary file for XLSX generation.');
        }
        @chmod($tmpFile, 0600);

        try {
            $zip = new ZipArchive();
            if ($zip->open($tmpFile, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
                throw new RuntimeException('Unable to create XLSX archive.');
            }

            $zip->addFromString('[Content_Types].xml', $this->buildContentTypesXml(count($sheets)));
            $zip->addFromString('_rels/.rels', $this->buildRootRelsXml());
            $zip->addFromString('xl/workbook.xml', $this->buildWorkbookXml($sheets));
            $zip->addFromString('xl/_rels/workbook.xml.rels', $this->buildWorkbookRelsXml(count($sheets)));
            $zip->addFromString('xl/styles.xml', $this->buildStylesXml());

            foreach ($sheets as $idx => $sheet) {
                $sheetNum = $idx + 1;
                $zip->addFromString("xl/worksheets/sheet{$sheetNum}.xml", $this->buildWorksheetXml($sheet));
            }

            $zip->close();

            return (string) file_get_contents($tmpFile);
        } finally {
            @unlink($tmpFile);
        }
    }

    /**
     * @param  array<string, mixed>|null  $workbookData
     * @param  array<int, array<string, mixed>>  $columnsSchema
     * @param  array<int, array<string, mixed>>  $rows
     * @return array<int, array{name: string, colWidths: array<int, float>, cells: array<int, array<int, array<string, mixed>>>}>
     */
    protected function normalizeSheets(?array $workbookData, array $columnsSchema, array $rows, string $fallbackTitle): array
    {
        if (is_array($workbookData) && ! empty($workbookData['sheets']) && is_array($workbookData['sheets'])) {
            $order = is_array($workbookData['sheetOrder'] ?? null) && $workbookData['sheetOrder'] !== []
                ? $workbookData['sheetOrder']
                : array_keys($workbookData['sheets']);

            $result = [];
            $usedNames = [];

            foreach ($order as $sheetId) {
                $rawSheet = $workbookData['sheets'][$sheetId] ?? null;
                if (! is_array($rawSheet)) {
                    continue;
                }

                $name = $this->sanitizeSheetName((string) ($rawSheet['name'] ?? 'Sheet ' . (count($result) + 1)), $usedNames);
                $usedNames[] = mb_strtolower($name);

                $colWidths = [];
                if (is_array($rawSheet['columnData'] ?? null)) {
                    foreach ($rawSheet['columnData'] as $colIdx => $colMeta) {
                        if (is_numeric($colIdx) && is_array($colMeta) && isset($colMeta['w']) && is_numeric($colMeta['w'])) {
                            $colWidths[(int) $colIdx] = max(8.0, min(65.0, round(((float) $colMeta['w']) / 7.5, 2)));
                        }
                    }
                }

                $cells = [];
                if (is_array($rawSheet['cellData'] ?? null)) {
                    foreach ($rawSheet['cellData'] as $rIdx => $rowCells) {
                        if (! is_numeric($rIdx) || ! is_array($rowCells)) {
                            continue;
                        }
                        $r = (int) $rIdx;
                        foreach ($rowCells as $cIdx => $cell) {
                            if (! is_numeric($cIdx) || ! is_array($cell)) {
                                continue;
                            }
                            $c = (int) $cIdx;
                            $formula = isset($cell['f']) && is_string($cell['f']) && trim($cell['f']) !== ''
                                ? ltrim(trim($cell['f']), '=')
                                : null;
                            $value = $cell['v'] ?? null;
                            if ($value === null && isset($cell['p']['body']['dataStream']) && is_string($cell['p']['body']['dataStream'])) {
                                $value = trim($cell['p']['body']['dataStream']);
                            }
                            if ($formula === null && ($value === null || $value === '')) {
                                continue;
                            }

                            $isBold = false;
                            if (is_array($cell['s'] ?? null)) {
                                $isBold = ! empty($cell['s']['bl']);
                            }

                            $cells[$r][$c] = [
                                'v' => $value,
                                'f' => $formula,
                                'header' => $r === 0 && $isBold,
                            ];
                        }
                    }
                }

                $result[] = [
                    'name' => $name,
                    'colWidths' => $colWidths,
                    'cells' => $cells,
                ];
            }

            if ($result !== []) {
                return $result;
            }
        }

        // Fallback: legacy columns_schema + rows
        $colWidths = [];
        $cells = [];

        if ($columnsSchema !== []) {
            foreach (array_values($columnsSchema) as $cIdx => $col) {
                $colWidths[$cIdx] = max(12.0, min(50.0, round(((float) ($col['width'] ?? 150)) / 7.5, 2)));
                $cells[0][$cIdx] = [
                    'v' => (string) ($col['label'] ?? $col['key'] ?? ('Column ' . ($cIdx + 1))),
                    'f' => null,
                    'header' => true,
                ];
            }

            foreach (array_values($rows) as $rIdx => $row) {
                $excelRow = $rIdx + 1;
                $rowCells = is_array($row['cells'] ?? null) ? $row['cells'] : (is_array($row) ? $row : []);
                foreach (array_values($columnsSchema) as $cIdx => $col) {
                    $key = (string) ($col['key'] ?? '');
                    $type = (string) ($col['type'] ?? 'text');
                    $val = $key !== '' ? ($rowCells[$key] ?? null) : null;

                    if ($type === 'formula' && $key === 'total') {
                        $excelRowNum = $excelRow + 1;
                        $cells[$excelRow][$cIdx] = [
                            'v' => null,
                            'f' => "C{$excelRowNum}*D{$excelRowNum}",
                            'header' => false,
                        ];
                    } elseif ($val !== null && $val !== '') {
                        $cells[$excelRow][$cIdx] = [
                            'v' => ($type === 'number' || $type === 'currency') && is_numeric($val) ? (float) $val : (string) $val,
                            'f' => null,
                            'header' => false,
                        ];
                    }
                }
            }
        }

        return [[
            'name' => $this->sanitizeSheetName($fallbackTitle !== '' ? 'Sheet 1' : 'Sheet 1', []),
            'colWidths' => $colWidths,
            'cells' => $cells,
        ]];
    }

    /**
     * @param  array{name: string, colWidths: array<int, float>, cells: array<int, array<int, array<string, mixed>>>}  $sheet
     */
    protected function buildWorksheetXml(array $sheet): string
    {
        $colsXml = '';
        if ($sheet['colWidths'] !== []) {
            ksort($sheet['colWidths']);
            $colsXml = '<cols>';
            foreach ($sheet['colWidths'] as $cIdx => $width) {
                $colNum = $cIdx + 1;
                $colsXml .= '<col min="' . $colNum . '" max="' . $colNum . '" width="' . $width . '" customWidth="1"/>';
            }
            $colsXml .= '</cols>';
        }

        $rowsXml = '';
        $cellsByRow = $sheet['cells'];
        ksort($cellsByRow);

        foreach ($cellsByRow as $rIdx => $rowCells) {
            $rowNum = $rIdx + 1;
            ksort($rowCells);
            $rowInner = '';

            foreach ($rowCells as $cIdx => $cell) {
                $ref = $this->colIndexToLetter($cIdx) . $rowNum;
                $styleAttr = ! empty($cell['header']) ? ' s="1"' : '';
                $formula = $cell['f'] ?? null;
                $val = $cell['v'] ?? null;

                if (is_string($formula) && $formula !== '') {
                    $rowInner .= '<c r="' . $ref . '"' . $styleAttr . '><f>' . $this->xmlEscape($formula) . '</f></c>';
                } elseif (is_bool($val)) {
                    $rowInner .= '<c r="' . $ref . '"' . $styleAttr . ' t="b"><v>' . ($val ? '1' : '0') . '</v></c>';
                } elseif (is_int($val) || is_float($val)) {
                    $rowInner .= '<c r="' . $ref . '"' . $styleAttr . '><v>' . $val . '</v></c>';
                } elseif ($val !== null && (string) $val !== '') {
                    $rowInner .= '<c r="' . $ref . '"' . $styleAttr . ' t="inlineStr"><is><t xml:space="preserve">'
                        . $this->xmlEscape((string) $val)
                        . '</t></is></c>';
                }
            }

            if ($rowInner !== '') {
                $rowsXml .= '<row r="' . $rowNum . '">' . $rowInner . '</row>';
            }
        }

        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            . $colsXml
            . '<sheetData>' . $rowsXml . '</sheetData>'
            . '</worksheet>';
    }

    protected function buildContentTypesXml(int $sheetCount): string
    {
        $overrides = '';
        for ($i = 1; $i <= $sheetCount; $i++) {
            $overrides .= '<Override PartName="/xl/worksheets/sheet' . $i . '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
        }

        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            . '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            . '<Default Extension="xml" ContentType="application/xml"/>'
            . '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            . '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
            . $overrides
            . '</Types>';
    }

    protected function buildRootRelsXml(): string
    {
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            . '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
            . '</Relationships>';
    }

    /**
     * @param  array<int, array{name: string}>  $sheets
     */
    protected function buildWorkbookXml(array $sheets): string
    {
        $sheetsXml = '';
        foreach ($sheets as $idx => $sheet) {
            $num = $idx + 1;
            $sheetsXml .= '<sheet name="' . $this->xmlEscape($sheet['name']) . '" sheetId="' . $num . '" r:id="rId' . $num . '"/>';
        }

        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
            . ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            . '<sheets>' . $sheetsXml . '</sheets>'
            . '</workbook>';
    }

    protected function buildWorkbookRelsXml(int $sheetCount): string
    {
        $rels = '';
        for ($i = 1; $i <= $sheetCount; $i++) {
            $rels .= '<Relationship Id="rId' . $i . '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' . $i . '.xml"/>';
        }
        $stylesId = $sheetCount + 1;
        $rels .= '<Relationship Id="rId' . $stylesId . '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>';

        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            . $rels
            . '</Relationships>';
    }

    protected function buildStylesXml(): string
    {
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            . '<fonts count="2">'
            . '<font><sz val="11"/><name val="Pyidaungsu"/></font>'
            . '<font><b/><sz val="11"/><color rgb="FF1E293B"/><name val="Pyidaungsu"/></font>'
            . '</fonts>'
            . '<fills count="3">'
            . '<fill><patternFill patternType="none"/></fill>'
            . '<fill><patternFill patternType="gray125"/></fill>'
            . '<fill><patternFill patternType="solid"><fgColor rgb="FFF0F4F9"/><bgColor indexed="64"/></patternFill></fill>'
            . '</fills>'
            . '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
            . '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
            . '<cellXfs count="2">'
            . '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
            . '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>'
            . '</cellXfs>'
            . '</styleSheet>';
    }

    protected function colIndexToLetter(int $index): string
    {
        $letter = '';
        $n = $index;
        while ($n >= 0) {
            $letter = chr(($n % 26) + 65) . $letter;
            $n = intdiv($n, 26) - 1;
        }

        return $letter;
    }

    /**
     * @param  array<int, string>  $usedLower
     */
    protected function sanitizeSheetName(string $raw, array $usedLower): string
    {
        $cleaned = preg_replace('/[\\\\\/\?\*\[\]:]/', ' ', trim($raw)) ?? 'Sheet';
        $cleaned = trim($cleaned) !== '' ? trim($cleaned) : 'Sheet 1';
        $cleaned = mb_substr($cleaned, 0, 31);

        $candidate = $cleaned;
        $suffix = 2;
        while (in_array(mb_strtolower($candidate), $usedLower, true)) {
            $tail = " ({$suffix})";
            $candidate = mb_substr($cleaned, 0, 31 - mb_strlen($tail)) . $tail;
            $suffix++;
        }

        return $candidate;
    }

    protected function xmlEscape(string $value): string
    {
        return htmlspecialchars($value, ENT_XML1 | ENT_QUOTES, 'UTF-8');
    }
}
