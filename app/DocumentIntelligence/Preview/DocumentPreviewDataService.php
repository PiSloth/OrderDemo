<?php

namespace App\DocumentIntelligence\Preview;

use App\Models\CompanyDocument;
use App\Models\CompanyDocumentRevision;
use DOMDocument;
use DOMElement;
use DOMXPath;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use SimpleXMLElement;
use ZipArchive;

class DocumentPreviewDataService
{
    /**
     * Convert an uploaded Excel (.xlsx/.csv) or Word (.docx/.txt) revision into
     * structured Univer workbook/document JSON for live in-browser rendering.
     *
     * @return array<string, mixed>
     */
    public function buildPreviewPayload(CompanyDocument $document, CompanyDocumentRevision $revision): array
    {
        $ext = strtolower((string) $revision->file_extension);
        $disk = $revision->storage_disk ?: (string) config('document_intelligence.storage_disk', 'documents_private');

        if (! $revision->storage_path || ! Storage::disk($disk)->exists($revision->storage_path)) {
            abort(404, 'Document file not found.');
        }

        $realPath = Storage::disk($disk)->path($revision->storage_path);

        if (in_array($ext, ['xlsx', 'csv'], true)) {
            $workbook = $ext === 'xlsx'
                ? $this->parseXlsxToUniverWorkbook($realPath, $document->title)
                : $this->parseCsvToUniverWorkbook($realPath, $document->title);

            return [
                'mode' => 'sheet',
                'extension' => $ext,
                'workbook_data' => $workbook,
            ];
        }

        if (in_array($ext, ['docx', 'txt'], true)) {
            $docData = $ext === 'docx'
                ? $this->parseDocxToUniverDoc($realPath, $document->title)
                : $this->parseTxtToUniverDoc($realPath, $document->title);

            return [
                'mode' => 'doc',
                'extension' => $ext,
                'document_data' => $docData,
            ];
        }

        return [
            'mode' => 'unsupported',
            'extension' => $ext,
        ];
    }

    /**
     * Parse an .xlsx OOXML archive into Univer IWorkbookData.
     *
     * @return array<string, mixed>
     */
    protected function parseXlsxToUniverWorkbook(string $path, string $title): array
    {
        $zip = new ZipArchive;
        if ($zip->open($path) !== true) {
            return $this->emptyWorkbook($title);
        }

        // 1. Read shared strings
        $sharedStrings = [];
        $ssXml = $zip->getFromName('xl/sharedStrings.xml');
        if ($ssXml !== false) {
            $xml = @simplexml_load_string($ssXml);
            if ($xml instanceof SimpleXMLElement) {
                $xml->registerXPathNamespace('s', 'http://schemas.openxmlformats.org/spreadsheetml/2006/main');
                foreach ($xml->si as $si) {
                    if (isset($si->t)) {
                        $sharedStrings[] = (string) $si->t;
                    } else {
                        $text = '';
                        foreach ($si->r as $run) {
                            $text .= (string) ($run->t ?? '');
                        }
                        $sharedStrings[] = $text;
                    }
                }
            }
        }

        // 1b. Read Office theme colors & xl/styles.xml -> Univer styles map
        $themePalette = $this->parseXlsxThemeColors($zip->getFromName('xl/theme/theme1.xml'));
        $univerStyles = $this->parseXlsxStyles($zip->getFromName('xl/styles.xml'), $themePalette);

        // 2. Map sheet names & paths via workbook.xml + workbook.xml.rels
        $rels = [];
        $relsXml = $zip->getFromName('xl/_rels/workbook.xml.rels');
        if ($relsXml !== false) {
            $rXml = @simplexml_load_string($relsXml);
            if ($rXml instanceof SimpleXMLElement) {
                foreach ($rXml->Relationship as $rel) {
                    $attrs = $rel->attributes();
                    $rels[(string) $attrs['Id']] = ltrim((string) $attrs['Target'], '/');
                }
            }
        }

        $sheetDefs = [];
        $wbXml = $zip->getFromName('xl/workbook.xml');
        if ($wbXml !== false) {
            $wXml = @simplexml_load_string($wbXml);
            if ($wXml instanceof SimpleXMLElement) {
                $namespaces = $wXml->getNamespaces(true);
                $rNs = $namespaces['r'] ?? 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
                if (isset($wXml->sheets->sheet)) {
                    $sheetNum = 0;
                    foreach ($wXml->sheets->sheet as $sNode) {
                        $sheetNum++;
                        $attrs = $sNode->attributes();
                        $rAttrs = $sNode->attributes($rNs);
                        $rId = (string) ($rAttrs['id'] ?? '');
                        $target = $rels[$rId] ?? ('worksheets/sheet' . $sheetNum . '.xml');
                        if (! str_starts_with($target, 'xl/')) {
                            $target = 'xl/' . ltrim($target, '/');
                        }
                        $sheetDefs[] = [
                            'id' => 'sheet_' . $sheetNum,
                            'name' => (string) ($attrs['name'] ?? ('Sheet' . $sheetNum)),
                            'path' => $target,
                        ];
                    }
                }
            }
        }

        if ($sheetDefs === []) {
            $sheetDefs[] = ['id' => 'sheet_1', 'name' => 'Sheet1', 'path' => 'xl/worksheets/sheet1.xml'];
        }

        $sheets = [];
        $sheetOrder = [];

        foreach ($sheetDefs as $def) {
            $sheetXml = $zip->getFromName($def['path']);
            $cellData = [];
            $columnData = [];
            $rowData = [];
            $mergeData = [];
            $maxRow = 0;
            $maxCol = 0;

            if ($sheetXml !== false) {
                $sXml = @simplexml_load_string($sheetXml);
                if ($sXml instanceof SimpleXMLElement) {
                    // Column widths (<cols><col min="" max="" width=""/>)
                    if (isset($sXml->cols->col)) {
                        foreach ($sXml->cols->col as $colNode) {
                            $minCol = max(0, ((int) $colNode['min']) - 1);
                            $maxColAttr = min(100, max($minCol, ((int) $colNode['max']) - 1));
                            $w = (float) ($colNode['width'] ?? 0);
                            if ($w > 0) {
                                $px = (int) round(max(45, min(520, $w * 7.5 + 8)));
                                for ($ci = $minCol; $ci <= $maxColAttr; $ci++) {
                                    $columnData[$ci] = ['w' => $px];
                                }
                            }
                        }
                    }

                    // Merged cells (<mergeCells><mergeCell ref="A1:D1"/>)
                    if (isset($sXml->mergeCells->mergeCell)) {
                        foreach ($sXml->mergeCells->mergeCell as $mNode) {
                            $mRef = (string) ($mNode['ref'] ?? '');
                            if (str_contains($mRef, ':')) {
                                [$startRef, $endRef] = explode(':', $mRef, 2);
                                [$sr, $sc] = $this->parseCellRef($startRef, 0);
                                [$er, $ec] = $this->parseCellRef($endRef, 0);
                                if ($sr <= 5000 && $er <= 5000) {
                                    $mergeData[] = [
                                        'startRow' => min($sr, $er),
                                        'endRow' => max($sr, $er),
                                        'startColumn' => min($sc, $ec),
                                        'endColumn' => max($sc, $ec),
                                    ];
                                }
                            }
                        }
                    }

                    if (isset($sXml->sheetData->row)) {
                        foreach ($sXml->sheetData->row as $rowNode) {
                            $rowNum = max(0, ((int) $rowNode['r']) - 1);
                            if ($rowNum > 5000) {
                                break; // Keep browser preview & PHP memory fast (up to 5,000 rows)
                            }
                            $ht = (float) ($rowNode['ht'] ?? 0);
                            if ($ht > 0) {
                                $rowData[$rowNum] = ['h' => (int) round(max(20, min(300, $ht * 1.333)))];
                            }

                            foreach ($rowNode->c as $cNode) {
                                $ref = (string) $cNode['r'];
                                [$rIdx, $cIdx] = $this->parseCellRef($ref, $rowNum);
                                $type = (string) $cNode['t'];
                                $styleAttr = isset($cNode['s']) ? (string) $cNode['s'] : '';
                                $formula = isset($cNode->f) ? trim((string) $cNode->f) : '';
                                $rawVal = isset($cNode->v) ? (string) $cNode->v : '';

                                $cellObj = [];
                                if ($formula !== '') {
                                    $cellObj['f'] = str_starts_with($formula, '=') ? $formula : ('=' . $formula);
                                }

                                if ($type === 's') {
                                    $ssIdx = (int) $rawVal;
                                    $cellObj['v'] = $sharedStrings[$ssIdx] ?? '';
                                    $cellObj['t'] = 1; // string
                                } elseif ($type === 'inlineStr') {
                                    $cellObj['v'] = (string) ($cNode->is->t ?? '');
                                    $cellObj['t'] = 1;
                                } elseif ($type === 'b') {
                                    $cellObj['v'] = $rawVal === '1' ? 1 : 0;
                                    $cellObj['t'] = 3; // boolean
                                } elseif ($type === 'str') {
                                    $cellObj['v'] = $rawVal;
                                    $cellObj['t'] = 1;
                                } elseif ($rawVal !== '') {
                                    if (is_numeric($rawVal)) {
                                        $cellObj['v'] = str_contains($rawVal, '.') ? (float) $rawVal : (int) $rawVal;
                                        $cellObj['t'] = 2; // number
                                    } else {
                                        $cellObj['v'] = $rawVal;
                                        $cellObj['t'] = 1;
                                    }
                                }

                                if ($styleAttr !== '' && isset($univerStyles['s_' . $styleAttr])) {
                                    $cellObj['s'] = 's_' . $styleAttr;
                                }

                                if ($cellObj !== []) {
                                    if (! isset($cellData[$rIdx])) {
                                        $cellData[$rIdx] = [];
                                    }
                                    $cellData[$rIdx][$cIdx] = $cellObj;
                                    $maxRow = max($maxRow, $rIdx + 1);
                                    $maxCol = max($maxCol, $cIdx + 1);
                                }
                            }
                        }
                    }
                }
            }

            $sheetOrder[] = $def['id'];
            $sheets[$def['id']] = [
                'id' => $def['id'],
                'name' => $def['name'],
                'rowCount' => max(50, $maxRow + 20),
                'columnCount' => max(20, $maxCol + 8),
                'defaultColumnWidth' => 115,
                'defaultRowHeight' => 24,
                'columnData' => $columnData === [] ? (object) [] : $columnData,
                'rowData' => $rowData === [] ? (object) [] : $rowData,
                'mergeData' => $mergeData,
                'cellData' => $cellData === [] ? (object) [] : $cellData,
            ];
        }

        $zip->close();

        return [
            'id' => 'preview_wb_' . substr(md5($path), 0, 10),
            'name' => $title,
            'appVersion' => '3.0.0-alpha',
            'locale' => 'enUS',
            'styles' => $univerStyles === [] ? (object) [] : $univerStyles,
            'sheetOrder' => $sheetOrder,
            'sheets' => $sheets,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    protected function parseCsvToUniverWorkbook(string $path, string $title): array
    {
        $cellData = [];
        $maxRow = 0;
        $maxCol = 0;

        $handle = @fopen($path, 'r');
        if ($handle) {
            $r = 0;
            while (($row = fgetcsv($handle)) !== false && $r < 5000) {
                foreach ($row as $c => $val) {
                    $str = (string) $val;
                    if ($r === 0 && $c === 0) {
                        $str = preg_replace('/^\xEF\xBB\xBF/', '', $str) ?? $str;
                    }
                    if ($str === '') {
                        continue;
                    }
                    $cellData[$r][$c] = is_numeric($str)
                        ? ['v' => str_contains($str, '.') ? (float) $str : (int) $str, 't' => 2]
                        : ['v' => $str, 't' => 1];
                    $maxCol = max($maxCol, $c + 1);
                }
                $r++;
                $maxRow = $r;
            }
            fclose($handle);
        }

        return [
            'id' => 'preview_csv_' . substr(md5($path), 0, 10),
            'name' => $title,
            'appVersion' => '3.0.0-alpha',
            'locale' => 'enUS',
            'styles' => (object) [],
            'sheetOrder' => ['sheet_1'],
            'sheets' => [
                'sheet_1' => [
                    'id' => 'sheet_1',
                    'name' => 'Sheet1',
                    'rowCount' => max(50, $maxRow + 20),
                    'columnCount' => max(20, $maxCol + 8),
                    'defaultColumnWidth' => 130,
                    'defaultRowHeight' => 26,
                    'cellData' => $cellData === [] ? (object) [] : $cellData,
                ],
            ],
        ];
    }

    /**
     * Parse an uploaded .docx file into rich Univer Docs IDocumentData JSON preserving
     * per-run styles (bold, italic, underline, strike, font size, text color), headings,
     * paragraph alignment, and list bullets.
     *
     * @return array<string, mixed>
     */
    protected function parseDocxToUniverDoc(string $path, string $title): array
    {
        $stream = '';
        $paragraphsMeta = [];
        $textRuns = [];
        $cursor = 0;

        $zip = new ZipArchive;
        if ($zip->open($path) === true) {
            $xmlStr = $zip->getFromName('word/document.xml');
            $zip->close();

            if ($xmlStr !== false) {
                $xml = @simplexml_load_string($xmlStr);
                if ($xml instanceof SimpleXMLElement) {
                    $xml->registerXPathNamespace('w', 'http://schemas.openxmlformats.org/wordprocessingml/2006/main');
                    $pNodes = $xml->xpath('//w:body/w:p | //w:body/w:tbl//w:tr') ?: [];

                    foreach ($pNodes as $node) {
                        $tag = $node->getName();

                        if ($tag === 'tr') {
                            $cells = $node->xpath('.//w:tc') ?: [];
                            $rowTexts = [];
                            foreach ($cells as $tc) {
                                $texts = $tc->xpath('.//w:t') ?: [];
                                $rowTexts[] = trim(implode('', array_map(static fn ($t) => (string) $t, $texts)));
                            }
                            $line = implode('   |   ', array_filter($rowTexts, static fn ($s) => $s !== ''));
                            if ($line !== '') {
                                $len = mb_strlen($line, 'UTF-8');
                                $textRuns[] = ['st' => $cursor, 'ed' => $cursor + $len, 'ts' => ['fs' => 10.5]];
                                $stream .= $line . "\r";
                                $paragraphsMeta[] = [
                                    'startIndex' => $cursor + $len,
                                    'paragraphStyle' => ['spaceAbove' => ['v' => 2], 'spaceBelow' => ['v' => 3], 'lineSpacing' => 1.25],
                                ];
                                $cursor += $len + 1;
                            }
                            continue;
                        }

                        // Paragraph style & alignment
                        $styleNode = $node->xpath('./w:pPr/w:pStyle/@w:val');
                        $styleVal = $styleNode ? strtolower((string) $styleNode[0]) : '';
                        $isTitle = str_contains($styleVal, 'title');
                        $isH1 = str_contains($styleVal, 'heading1') || $styleVal === 'heading 1';
                        $isH2 = str_contains($styleVal, 'heading2') || $styleVal === 'heading 2';
                        $isH3 = str_contains($styleVal, 'heading3') || $styleVal === 'heading 3';
                        $isHeading = $isTitle || $isH1 || $isH2 || $isH3 || str_contains($styleVal, 'heading');

                        $jcNode = $node->xpath('./w:pPr/w:jc/@w:val');
                        $jc = $jcNode ? strtolower((string) $jcNode[0]) : 'left';
                        $hAlign = match ($jc) {
                            'center' => 2,
                            'right' => 3,
                            'both', 'distribute' => 4,
                            default => 1,
                        };

                        $hasNumPr = count($node->xpath('./w:pPr/w:numPr') ?: []) > 0;
                        $paraStart = $cursor;

                        if ($hasNumPr) {
                            $bullet = '•  ';
                            $bLen = mb_strlen($bullet, 'UTF-8');
                            $stream .= $bullet;
                            $cursor += $bLen;
                        }

                        $rNodes = $node->xpath('./w:r | ./w:hyperlink/w:r') ?: [];
                        foreach ($rNodes as $rNode) {
                            $tNodes = $rNode->xpath('./w:t') ?: [];
                            $rText = implode('', array_map(static fn ($t) => (string) $t, $tNodes));
                            $rText = str_replace(["\r", "\n"], ' ', $rText);
                            $rLen = mb_strlen($rText, 'UTF-8');
                            if ($rLen === 0) {
                                continue;
                            }

                            $ts = [
                                'fs' => $isTitle ? 20 : ($isH1 ? 16 : ($isH2 ? 13.5 : ($isH3 ? 12 : 11))),
                            ];

                            $szNode = $rNode->xpath('./w:rPr/w:sz/@w:val');
                            if ($szNode && (int) $szNode[0] > 0) {
                                $ts['fs'] = round(((int) $szNode[0]) / 2, 1);
                            }

                            if ($isHeading || count($rNode->xpath('./w:rPr/w:b') ?: []) > 0) {
                                $ts['bl'] = 1;
                            }
                            if (count($rNode->xpath('./w:rPr/w:i') ?: []) > 0) {
                                $ts['it'] = 1;
                            }
                            if (count($rNode->xpath('./w:rPr/w:u') ?: []) > 0) {
                                $ts['ul'] = ['s' => 1];
                            }
                            if (count($rNode->xpath('./w:rPr/w:strike') ?: []) > 0) {
                                $ts['st'] = ['s' => 1];
                            }

                            $colorNode = $rNode->xpath('./w:rPr/w:color/@w:val');
                            if ($colorNode) {
                                $hex = strtoupper(trim((string) $colorNode[0]));
                                if (preg_match('/^[0-9A-F]{6}$/', $hex)) {
                                    $ts['cl'] = ['rgb' => '#' . $hex];
                                }
                            } elseif ($isTitle || $isH1) {
                                $ts['cl'] = ['rgb' => '#0F172A'];
                            }

                            $textRuns[] = [
                                'st' => $cursor,
                                'ed' => $cursor + $rLen,
                                'ts' => $ts,
                            ];
                            $stream .= $rText;
                            $cursor += $rLen;
                        }

                        $stream .= "\r";
                        $pStyle = [
                            'horizontalAlign' => $hAlign,
                            'spaceAbove' => ['v' => $isHeading ? 10 : 2],
                            'spaceBelow' => ['v' => $isHeading ? 6 : 4],
                            'lineSpacing' => 1.35,
                        ];
                        if ($hasNumPr) {
                            $pStyle['indentStart'] = ['v' => 18];
                        }
                        $paragraphsMeta[] = [
                            'startIndex' => $cursor,
                            'paragraphStyle' => $pStyle,
                        ];
                        $cursor += 1;
                    }
                }
            }
        }

        if ($paragraphsMeta === []) {
            return $this->buildUniverDocFromParagraphs(
                [['text' => $title, 'isHeading' => true, 'bold' => true]],
                $title,
                md5($path)
            );
        }

        $stream .= "\n";

        return [
            'id' => 'preview_doc_' . substr(md5($path), 0, 10),
            'title' => $title,
            'body' => [
                'dataStream' => $stream,
                'textRuns' => $textRuns,
                'paragraphs' => $paragraphsMeta,
                'sectionBreaks' => [
                    ['startIndex' => $cursor],
                ],
            ],
            'documentStyle' => [
                'pageSize' => ['width' => 595, 'height' => 842],
                'marginTop' => 50,
                'marginBottom' => 50,
                'marginRight' => 56,
                'marginLeft' => 56,
            ],
        ];
    }

    /**
     * Extract Office theme palette (theme 0..9) for accurate Excel colors.
     *
     * @return array<int, string>
     */
    protected function parseXlsxThemeColors(string|false $themeXml): array
    {
        $defaults = [
            0 => '#FFFFFF', 1 => '#000000', 2 => '#E7E6E6', 3 => '#44546A',
            4 => '#4472C4', 5 => '#ED7D31', 6 => '#A5A5A5', 7 => '#FFC000',
            8 => '#5B9BD5', 9 => '#70AD47',
        ];
        if ($themeXml === false) {
            return $defaults;
        }
        $xml = @simplexml_load_string($themeXml);
        if (! $xml instanceof SimpleXMLElement) {
            return $defaults;
        }
        $xml->registerXPathNamespace('a', 'http://schemas.openxmlformats.org/drawingml/2006/main');
        $order = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'];
        foreach ($order as $idx => $name) {
            $srgb = $xml->xpath("//a:clrScheme/a:{$name}/a:srgbClr/@val");
            $sys = $xml->xpath("//a:clrScheme/a:{$name}/a:sysClr/@lastClr");
            $hex = $srgb ? (string) $srgb[0] : ($sys ? (string) $sys[0] : '');
            if (preg_match('/^[0-9A-Fa-f]{6}$/', $hex)) {
                $defaults[$idx] = '#' . strtoupper($hex);
            }
        }
        return $defaults;
    }

    /**
     * Parse xl/styles.xml into Univer IStyleData entries keyed by s_{xfIndex}.
     *
     * @param  array<int, string>  $themePalette
     * @return array<string, array<string, mixed>>
     */
    protected function parseXlsxStyles(string|false $stylesXml, array $themePalette): array
    {
        if ($stylesXml === false) {
            return [];
        }
        $xml = @simplexml_load_string($stylesXml);
        if (! $xml instanceof SimpleXMLElement) {
            return [];
        }

        $fonts = [];
        if (isset($xml->fonts->font)) {
            foreach ($xml->fonts->font as $f) {
                $fontStyle = [];
                if (isset($f->b)) {
                    $fontStyle['bl'] = 1;
                }
                if (isset($f->i)) {
                    $fontStyle['it'] = 1;
                }
                if (isset($f->u)) {
                    $fontStyle['ul'] = ['s' => 1];
                }
                if (isset($f->sz['val'])) {
                    $fontStyle['fs'] = (float) $f->sz['val'];
                }
                if (isset($f->color)) {
                    $hex = $this->resolveXlsxColor($f->color, $themePalette);
                    if ($hex) {
                        $fontStyle['cl'] = ['rgb' => $hex];
                    }
                }
                $fonts[] = $fontStyle;
            }
        }

        $fills = [];
        if (isset($xml->fills->fill)) {
            foreach ($xml->fills->fill as $fill) {
                $bgHex = null;
                if (isset($fill->patternFill) && (string) ($fill->patternFill['patternType'] ?? '') === 'solid') {
                    if (isset($fill->patternFill->fgColor)) {
                        $bgHex = $this->resolveXlsxColor($fill->patternFill->fgColor, $themePalette);
                    }
                }
                $fills[] = $bgHex ? ['bg' => ['rgb' => $bgHex]] : [];
            }
        }

        $borders = [];
        if (isset($xml->borders->border)) {
            foreach ($xml->borders->border as $b) {
                $bd = [];
                foreach (['top' => 't', 'bottom' => 'b', 'left' => 'l', 'right' => 'r'] as $side => $uKey) {
                    if (isset($b->{$side}) && ! empty((string) ($b->{$side}['style'] ?? ''))) {
                        $colorHex = isset($b->{$side}->color)
                            ? ($this->resolveXlsxColor($b->{$side}->color, $themePalette) ?: '#CBD5E1')
                            : '#CBD5E1';
                        $bd[$uKey] = ['s' => 1, 'cl' => ['rgb' => $colorHex]];
                    }
                }
                $borders[] = $bd !== [] ? ['bd' => $bd] : [];
            }
        }

        $styles = [];
        if (isset($xml->cellXfs->xf)) {
            $xfIdx = 0;
            foreach ($xml->cellXfs->xf as $xf) {
                $st = [];
                $fontId = (int) ($xf['fontId'] ?? 0);
                $fillId = (int) ($xf['fillId'] ?? 0);
                $borderId = (int) ($xf['borderId'] ?? 0);

                if (isset($fonts[$fontId])) {
                    $st = array_merge($st, $fonts[$fontId]);
                }
                if ($fillId > 1 && isset($fills[$fillId])) {
                    $st = array_merge($st, $fills[$fillId]);
                }
                if ($borderId > 0 && isset($borders[$borderId])) {
                    $st = array_merge($st, $borders[$borderId]);
                }

                if (isset($xf->alignment)) {
                    $h = strtolower((string) ($xf->alignment['horizontal'] ?? ''));
                    if ($h === 'left') {
                        $st['ht'] = 1;
                    } elseif ($h === 'center') {
                        $st['ht'] = 2;
                    } elseif ($h === 'right') {
                        $st['ht'] = 3;
                    }

                    $v = strtolower((string) ($xf->alignment['vertical'] ?? ''));
                    if ($v === 'top') {
                        $st['vt'] = 1;
                    } elseif ($v === 'center') {
                        $st['vt'] = 2;
                    } elseif ($v === 'bottom') {
                        $st['vt'] = 3;
                    }

                    if ((string) ($xf->alignment['wrapText'] ?? '') === '1') {
                        $st['tb'] = 3;
                    }
                }

                if ($st !== []) {
                    $styles['s_' . $xfIdx] = $st;
                }
                $xfIdx++;
            }
        }

        return $styles;
    }

    /**
     * @param  array<int, string>  $themePalette
     */
    protected function resolveXlsxColor(SimpleXMLElement $colorNode, array $themePalette): ?string
    {
        $rgb = strtoupper(trim((string) ($colorNode['rgb'] ?? '')));
        if (strlen($rgb) === 8 && preg_match('/^[0-9A-F]{8}$/', $rgb)) {
            return '#' . substr($rgb, 2);
        }
        if (strlen($rgb) === 6 && preg_match('/^[0-9A-F]{6}$/', $rgb)) {
            return '#' . $rgb;
        }
        if (isset($colorNode['theme'])) {
            $idx = (int) $colorNode['theme'];
            return $themePalette[$idx] ?? null;
        }
        return null;
    }

    /**
     * @return array<string, mixed>
     */
    protected function parseTxtToUniverDoc(string $path, string $title): array
    {
        $raw = (string) @file_get_contents($path);
        $lines = preg_split("/\r\n|\n|\r/", $raw) ?: [''];
        $paragraphs = array_map(static fn ($line): array => [
            'text' => (string) $line,
            'isHeading' => false,
            'bold' => false,
        ], array_slice($lines, 0, 2000));

        return $this->buildUniverDocFromParagraphs($paragraphs, $title, md5($path));
    }

    /**
     * @param  array<int, array{text: string, isHeading: bool, bold: bool}>  $lines
     * @return array<string, mixed>
     */
    protected function buildUniverDocFromParagraphs(array $lines, string $title, string $hash): array
    {
        $stream = '';
        $paragraphsMeta = [];
        $textRuns = [];
        $cursor = 0;

        foreach ($lines as $line) {
            $text = str_replace(["\r", "\n"], ' ', $line['text']);
            $len = mb_strlen($text, 'UTF-8');

            if ($len > 0) {
                $ts = ['fs' => $line['isHeading'] ? 16 : 11];
                if ($line['bold']) {
                    $ts['bl'] = 1;
                }
                $textRuns[] = [
                    'st' => $cursor,
                    'ed' => $cursor + $len,
                    'ts' => $ts,
                ];
            }

            $stream .= $text . "\r";
            $paragraphsMeta[] = [
                'startIndex' => $cursor + $len,
                'paragraphStyle' => [
                    'spaceAbove' => ['v' => $line['isHeading'] ? 10 : 2],
                    'spaceBelow' => ['v' => $line['isHeading'] ? 6 : 4],
                    'lineSpacing' => 1.35,
                ],
            ];
            $cursor += $len + 1;
        }

        $stream .= "\n";

        return [
            'id' => 'preview_doc_' . substr($hash, 0, 10),
            'title' => $title,
            'body' => [
                'dataStream' => $stream,
                'textRuns' => $textRuns,
                'paragraphs' => $paragraphsMeta,
                'sectionBreaks' => [
                    ['startIndex' => $cursor],
                ],
            ],
            'documentStyle' => [
                'pageSize' => ['width' => 595, 'height' => 842],
                'marginTop' => 50,
                'marginBottom' => 50,
                'marginRight' => 56,
                'marginLeft' => 56,
            ],
        ];
    }

    /**
     * @return array{0: int, 1: int}
     */
    protected function parseCellRef(string $ref, int $fallbackRow): array
    {
        if (! preg_match('/^([A-Z]+)(\d+)$/i', $ref, $m)) {
            return [$fallbackRow, 0];
        }
        $letters = strtoupper($m[1]);
        $col = 0;
        for ($i = 0; $i < strlen($letters); $i++) {
            $col = $col * 26 + (ord($letters[$i]) - ord('A') + 1);
        }
        return [max(0, ((int) $m[2]) - 1), max(0, $col - 1)];
    }

    /**
     * Build a real OOXML .xlsx binary from a Univer IWorkbookData snapshot (multi-sheet + formulas).
     *
     * @param  array<string, mixed>  $workbookData
     */
    public function buildXlsxBinaryFromUniverWorkbook(array $workbookData): string
    {
        $tmpFile = tempnam(sys_get_temp_dir(), 'stt_xlsx_');
        if ($tmpFile === false) {
            throw new \RuntimeException('Unable to allocate temporary file for XLSX generation.');
        }

        $zip = new ZipArchive;
        if ($zip->open($tmpFile, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
            @unlink($tmpFile);
            throw new \RuntimeException('Unable to create XLSX archive.');
        }

        $sheetsMap = is_array($workbookData['sheets'] ?? null) ? $workbookData['sheets'] : [];
        $sheetOrder = is_array($workbookData['sheetOrder'] ?? null) && $workbookData['sheetOrder'] !== []
            ? $workbookData['sheetOrder']
            : array_keys($sheetsMap);

        if ($sheetOrder === []) {
            $sheetOrder = ['sheet_1'];
            $sheetsMap['sheet_1'] = ['id' => 'sheet_1', 'name' => 'Sheet1', 'cellData' => []];
        }

        $sheetOverridesXml = '';
        $wbSheetsXml = '';
        $wbRelsXml = '';
        $sheetIdx = 1;

        foreach ($sheetOrder as $sid) {
            $sheet = $sheetsMap[$sid] ?? null;
            if (! is_array($sheet)) {
                continue;
            }
            $sheetName = substr(preg_replace('/[:\\\\\/?*\[\]]/', '_', (string) ($sheet['name'] ?? ("Sheet{$sheetIdx}"))) ?: "Sheet{$sheetIdx}", 0, 31);
            $rId = 'rId' . $sheetIdx;
            $sheetOverridesXml .= '<Override PartName="/xl/worksheets/sheet' . $sheetIdx . '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
            $wbSheetsXml .= '<sheet name="' . $this->xmlEscape($sheetName) . '" sheetId="' . $sheetIdx . '" r:id="' . $rId . '"/>';
            $wbRelsXml .= '<Relationship Id="' . $rId . '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' . $sheetIdx . '.xml"/>';

            $cellData = is_array($sheet['cellData'] ?? null) ? $sheet['cellData'] : [];
            ksort($cellData, SORT_NUMERIC);

            $rowsXml = '';
            foreach ($cellData as $rowIndex => $cols) {
                if (! is_array($cols) || $cols === []) {
                    continue;
                }
                ksort($cols, SORT_NUMERIC);
                $excelRow = ((int) $rowIndex) + 1;
                $cellsXml = '';

                foreach ($cols as $colIndex => $cell) {
                    if (! is_array($cell)) {
                        continue;
                    }
                    $ref = $this->columnIndexToLetters((int) $colIndex) . $excelRow;
                    $formula = isset($cell['f']) && is_string($cell['f']) ? trim($cell['f']) : '';
                    $val = $cell['v'] ?? null;

                    if ($formula !== '') {
                        $fBody = ltrim($formula, '=');
                        $cached = ($val !== null && $val !== '') ? '<v>' . $this->xmlEscape((string) $val) . '</v>' : '';
                        $cellsXml .= '<c r="' . $ref . '"><f>' . $this->xmlEscape($fBody) . '</f>' . $cached . '</c>';
                    } elseif ($val !== null && $val !== '') {
                        if (is_bool($val) || ((int) ($cell['t'] ?? 0) === 3)) {
                            $cellsXml .= '<c r="' . $ref . '" t="b"><v>' . ($val ? '1' : '0') . '</v></c>';
                        } elseif ((is_int($val) || is_float($val) || (is_numeric($val) && (int) ($cell['t'] ?? 0) !== 1))) {
                            $cellsXml .= '<c r="' . $ref . '"><v>' . $this->xmlEscape((string) $val) . '</v></c>';
                        } else {
                            $cellsXml .= '<c r="' . $ref . '" t="inlineStr"><is><t xml:space="preserve">' . $this->xmlEscape((string) $val) . '</t></is></c>';
                        }
                    }
                }

                if ($cellsXml !== '') {
                    $rowsXml .= '<row r="' . $excelRow . '">' . $cellsXml . '</row>';
                }
            }

            $sheetXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                . '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
                . '<sheetData>' . $rowsXml . '</sheetData>'
                . '</worksheet>';

            $zip->addFromString("xl/worksheets/sheet{$sheetIdx}.xml", $sheetXml);
            $sheetIdx++;
        }

        $contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            . '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            . '<Default Extension="xml" ContentType="application/xml"/>'
            . '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            . $sheetOverridesXml
            . '</Types>';

        $rootRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            . '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
            . '</Relationships>';

        $workbookXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            . '<sheets>' . $wbSheetsXml . '</sheets>'
            . '</workbook>';

        $workbookRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            . $wbRelsXml
            . '</Relationships>';

        $zip->addFromString('[Content_Types].xml', $contentTypes);
        $zip->addFromString('_rels/.rels', $rootRels);
        $zip->addFromString('xl/workbook.xml', $workbookXml);
        $zip->addFromString('xl/_rels/workbook.xml.rels', $workbookRels);
        $zip->close();

        $binary = (string) file_get_contents($tmpFile);
        @unlink($tmpFile);

        return $binary;
    }

    /**
     * Build a real OOXML .docx binary from a Univer Docs IDocumentData snapshot.
     *
     * @param  array<string, mixed>  $documentData
     */
    public function buildDocxBinaryFromUniverDoc(array $documentData, string $fallbackTitle): string
    {
        $tmpFile = tempnam(sys_get_temp_dir(), 'stt_udocx_');
        if ($tmpFile === false) {
            throw new \RuntimeException('Unable to allocate temporary file for DOCX generation.');
        }

        $zip = new ZipArchive;
        if ($zip->open($tmpFile, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
            @unlink($tmpFile);
            throw new \RuntimeException('Unable to create DOCX archive.');
        }

        $stream = (string) ($documentData['body']['dataStream'] ?? '');
        $stream = rtrim($stream, "\n");
        $textRuns = is_array($documentData['body']['textRuns'] ?? null) ? $documentData['body']['textRuns'] : [];

        $bodyXml = '';
        if ($stream === '') {
            $bodyXml = '<w:p><w:pPr><w:spacing w:after="120"/></w:pPr><w:r><w:t xml:space="preserve">'
                . $this->xmlEscape($fallbackTitle)
                . '</w:t></w:r></w:p>';
        } else {
            $lines = explode("\r", $stream);
            $offset = 0;

            foreach ($lines as $line) {
                $clean = str_replace(["\r", "\n"], '', $line);
                $lineLen = mb_strlen($clean, 'UTF-8');
                $lineStart = $offset;
                $lineEnd = $offset + $lineLen;
                // Advance past this line plus the "\r" delimiter
                $offset = $lineEnd + 1;

                if ($lineLen === 0) {
                    $bodyXml .= '<w:p><w:pPr><w:spacing w:after="120"/></w:pPr></w:p>';
                    continue;
                }

                // Collect formatting runs overlapping [lineStart, lineEnd)
                $boundaries = [$lineStart, $lineEnd];
                $overlapping = [];
                foreach ($textRuns as $run) {
                    if (! is_array($run) || ! isset($run['st'], $run['ed'])) {
                        continue;
                    }
                    $st = max($lineStart, (int) $run['st']);
                    $ed = min($lineEnd, (int) $run['ed']);
                    if ($ed > $st) {
                        $overlapping[] = ['st' => $st, 'ed' => $ed, 'ts' => is_array($run['ts'] ?? null) ? $run['ts'] : []];
                        $boundaries[] = $st;
                        $boundaries[] = $ed;
                    }
                }

                $boundaries = array_values(array_unique($boundaries));
                sort($boundaries, SORT_NUMERIC);

                $runsXml = '';
                $countB = count($boundaries);
                for ($i = 0; $i < $countB - 1; $i++) {
                    $segSt = $boundaries[$i];
                    $segEd = $boundaries[$i + 1];
                    if ($segEd <= $segSt) {
                        continue;
                    }

                    $segText = mb_substr($clean, $segSt - $lineStart, $segEd - $segSt, 'UTF-8');
                    if ($segText === '') {
                        continue;
                    }

                    $mergedTs = [];
                    foreach ($overlapping as $ov) {
                        if ($ov['st'] <= $segSt && $ov['ed'] >= $segEd) {
                            $mergedTs = array_merge($mergedTs, $ov['ts']);
                        }
                    }

                    $rPr = $this->buildUniverRunPropertiesXml($mergedTs);
                    $runsXml .= '<w:r>' . $rPr . '<w:t xml:space="preserve">' . $this->xmlEscape($segText) . '</w:t></w:r>';
                }

                $bodyXml .= '<w:p><w:pPr><w:spacing w:after="120"/></w:pPr>' . $runsXml . '</w:p>';
            }
        }

        $contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            . '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            . '<Default Extension="xml" ContentType="application/xml"/>'
            . '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
            . '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
            . '</Types>';

        $rootRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            . '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
            . '</Relationships>';

        $docRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            . '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
            . '</Relationships>';

        $stylesXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            . '<w:style w:type="paragraph" w:default="1" w:styleId="Normal">'
            . '<w:name w:val="Normal"/>'
            . '<w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Pyidaungsu" w:eastAsia="Pyidaungsu"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr>'
            . '</w:style></w:styles>';

        $documentXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            . '<w:body>' . $bodyXml
            . '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>'
            . '</w:body></w:document>';

        $zip->addFromString('[Content_Types].xml', $contentTypes);
        $zip->addFromString('_rels/.rels', $rootRels);
        $zip->addFromString('word/_rels/document.xml.rels', $docRels);
        $zip->addFromString('word/styles.xml', $stylesXml);
        $zip->addFromString('word/document.xml', $documentXml);
        $zip->close();

        $binary = (string) file_get_contents($tmpFile);
        @unlink($tmpFile);

        return $binary;
    }

    /**
     * Convert a Univer ITextStyle map into OOXML <w:rPr> XML.
     *
     * @param  array<string, mixed>  $ts
     */
    protected function buildUniverRunPropertiesXml(array $ts): string
    {
        if ($ts === []) {
            return '';
        }

        $rPr = '';
        if (! empty($ts['bl'])) {
            $rPr .= '<w:b/>';
        }
        if (! empty($ts['it'])) {
            $rPr .= '<w:i/>';
        }
        if (! empty($ts['ul']['s'])) {
            $rPr .= '<w:u w:val="single"/>';
        }
        if (! empty($ts['st']['s'])) {
            $rPr .= '<w:strike/>';
        }
        if (! empty($ts['fs']) && is_numeric($ts['fs'])) {
            $halfPoints = max(12, min(144, (int) round(((float) $ts['fs']) * 2)));
            $rPr .= '<w:sz w:val="' . $halfPoints . '"/><w:szCs w:val="' . $halfPoints . '"/>';
        }
        if (! empty($ts['cl']['rgb']) && is_string($ts['cl']['rgb'])) {
            $rgb = ltrim(trim($ts['cl']['rgb']), '#');
            if (preg_match('/^[0-9A-Fa-f]{6}$/', $rgb)) {
                $rPr .= '<w:color w:val="' . strtoupper($rgb) . '"/>';
            }
        }

        return $rPr !== '' ? '<w:rPr>' . $rPr . '</w:rPr>' : '';
    }

    /**
     * Convert an uploaded .docx or .txt file into rich HTML (headings, inline styles, lists, tables, and embedded images)
     * for Live Word Document creation.
     */
    public function parseDocFileToHtml(CompanyDocument $document, CompanyDocumentRevision $revision): string
    {
        $ext = strtolower((string) $revision->file_extension);
        $disk = $revision->storage_disk ?: (string) config('document_intelligence.storage_disk', 'documents_private');

        if (! $revision->storage_path || ! Storage::disk($disk)->exists($revision->storage_path)) {
            return '<h1>' . e($document->title) . '</h1><p></p>';
        }

        $realPath = Storage::disk($disk)->path($revision->storage_path);

        if ($ext === 'docx') {
            $richHtml = $this->parseDocxToRichHtml($realPath);
            if ($richHtml !== '') {
                return $richHtml;
            }
        }

        $payload = $this->buildPreviewPayload($document, $revision);
        if (($payload['mode'] ?? '') !== 'doc') {
            return '<h1>' . e($document->title) . '</h1><p></p>';
        }

        $stream = rtrim((string) ($payload['document_data']['body']['dataStream'] ?? ''), "\n");
        $lines = $stream !== '' ? explode("\r", $stream) : [$document->title];
        $html = '';
        foreach ($lines as $idx => $line) {
            $text = trim(str_replace(["\r", "\n"], '', $line));
            if ($text === '') {
                continue;
            }
            $html .= $idx === 0 ? '<h1>' . e($text) . '</h1>' : '<p>' . e($text) . '</p>';
        }

        return $html !== '' ? $html : '<h1>' . e($document->title) . '</h1><p></p>';
    }

    /**
     * Parse an OOXML .docx archive into TipTap-compatible HTML, extracting embedded images to public storage.
     */
    protected function parseDocxToRichHtml(string $path): string
    {
        $zip = new ZipArchive;
        if ($zip->open($path) !== true) {
            return '';
        }

        try {
            $docXml = $zip->getFromName('word/document.xml');
            if (! is_string($docXml) || trim($docXml) === '') {
                return '';
            }

            // Build relationship map (rId -> target & type) for images and hyperlinks
            $rels = [];
            $relsXml = $zip->getFromName('word/_rels/document.xml.rels');
            if (is_string($relsXml) && $relsXml !== '') {
                $rXml = @simplexml_load_string($relsXml);
                if ($rXml instanceof SimpleXMLElement) {
                    foreach ($rXml->Relationship as $rel) {
                        $attrs = $rel->attributes();
                        $rels[(string) $attrs['Id']] = [
                            'target' => (string) $attrs['Target'],
                            'type' => (string) $attrs['Type'],
                        ];
                    }
                }
            }

            $dom = new DOMDocument;
            $prev = libxml_use_internal_errors(true);
            $loaded = $dom->loadXML($docXml, LIBXML_NONET);
            libxml_clear_errors();
            libxml_use_internal_errors($prev);

            if (! $loaded) {
                return '';
            }

            $xpath = new DOMXPath($dom);
            $xpath->registerNamespace('w', 'http://schemas.openxmlformats.org/wordprocessingml/2006/main');
            $xpath->registerNamespace('r', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships');
            $xpath->registerNamespace('a', 'http://schemas.openxmlformats.org/drawingml/2006/main');
            $xpath->registerNamespace('wp', 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing');

            $bodyNode = $xpath->query('//w:body')->item(0);
            if (! $bodyNode instanceof DOMElement) {
                return '';
            }

            $uploadedMediaCache = [];
            $html = '';
            $inList = false;

            foreach ($bodyNode->childNodes as $child) {
                if (! $child instanceof DOMElement) {
                    continue;
                }

                $localName = $child->localName;

                if ($localName === 'p') {
                    $hasNumPr = ($xpath->query('./w:pPr/w:numPr', $child)?->length ?? 0) > 0;
                    $paraHtml = $this->renderDocxParagraphToHtml($child, $xpath, $zip, $rels, $uploadedMediaCache, $hasNumPr);

                    if ($hasNumPr) {
                        if (! $inList) {
                            $html .= '<ul>';
                            $inList = true;
                        }
                        $html .= $paraHtml;
                    } else {
                        if ($inList) {
                            $html .= '</ul>';
                            $inList = false;
                        }
                        $html .= $paraHtml;
                    }
                } elseif ($localName === 'tbl') {
                    if ($inList) {
                        $html .= '</ul>';
                        $inList = false;
                    }
                    $html .= $this->renderDocxTableToHtml($child, $xpath, $zip, $rels, $uploadedMediaCache);
                }
            }

            if ($inList) {
                $html .= '</ul>';
            }

            return trim($html);
        } finally {
            $zip->close();
        }
    }

    /**
     * @param  array<string, array{target: string, type: string}>  $rels
     * @param  array<string, string>  $uploadedMediaCache
     */
    protected function renderDocxParagraphToHtml(
        DOMElement $pNode,
        DOMXPath $xpath,
        ZipArchive $zip,
        array $rels,
        array &$uploadedMediaCache,
        bool $asListItem = false
    ): string {
        $styleVal = (string) ($xpath->query('./w:pPr/w:pStyle/@w:val', $pNode)?->item(0)?->nodeValue ?? '');
        $jcVal = strtolower((string) ($xpath->query('./w:pPr/w:jc/@w:val', $pNode)?->item(0)?->nodeValue ?? ''));

        $tag = 'p';
        if ($asListItem) {
            $tag = 'li';
        } elseif (preg_match('/^(Heading|Title)1?$/i', $styleVal)) {
            $tag = 'h1';
        } elseif (preg_match('/^Heading2$/i', $styleVal)) {
            $tag = 'h2';
        } elseif (preg_match('/^Heading[3-6]$/i', $styleVal)) {
            $tag = 'h3';
        }

        $alignMap = ['center' => 'center', 'right' => 'right', 'both' => 'justify', 'justify' => 'justify'];
        $styleAttr = isset($alignMap[$jcVal]) ? ' style="text-align: ' . $alignMap[$jcVal] . ';"' : '';

        $innerHtml = '';
        $imagesHtml = '';

        foreach ($pNode->childNodes as $child) {
            if (! $child instanceof DOMElement) {
                continue;
            }

            if ($child->localName === 'hyperlink') {
                $rId = (string) $child->getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
                $href = $rels[$rId]['target'] ?? '';
                $linkInner = '';
                foreach ($child->childNodes as $rNode) {
                    if ($rNode instanceof DOMElement && $rNode->localName === 'r') {
                        $linkInner .= $this->renderDocxRunToHtml($rNode, $xpath, $zip, $rels, $uploadedMediaCache, $imagesHtml);
                    }
                }
                if ($href !== '' && preg_match('/^https?:\/\//i', $href)) {
                    $innerHtml .= '<a href="' . e($href) . '">' . $linkInner . '</a>';
                } else {
                    $innerHtml .= $linkInner;
                }
            } elseif ($child->localName === 'r') {
                $innerHtml .= $this->renderDocxRunToHtml($child, $xpath, $zip, $rels, $uploadedMediaCache, $imagesHtml);
            }
        }

        $out = '';
        if (trim(strip_tags($innerHtml)) !== '' || $imagesHtml === '') {
            $out .= "<{$tag}{$styleAttr}>{$innerHtml}</{$tag}>";
        }
        if ($imagesHtml !== '') {
            $out .= $imagesHtml;
        }

        return $out;
    }

    /**
     * @param  array<string, array{target: string, type: string}>  $rels
     * @param  array<string, string>  $uploadedMediaCache
     */
    protected function renderDocxRunToHtml(
        DOMElement $rNode,
        DOMXPath $xpath,
        ZipArchive $zip,
        array $rels,
        array &$uploadedMediaCache,
        string &$imagesHtml
    ): string {
        // Extract any embedded images (<w:drawing>...<a:blip r:embed="rIdX"/>)
        foreach ($xpath->query('.//a:blip', $rNode) ?: [] as $blip) {
            if (! $blip instanceof DOMElement) {
                continue;
            }
            $rId = (string) $blip->getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed');
            if ($rId === '' || ! isset($rels[$rId])) {
                continue;
            }
            $target = ltrim($rels[$rId]['target'], '/');
            $zipPath = str_starts_with($target, 'word/') ? $target : ('word/' . $target);

            if (! isset($uploadedMediaCache[$zipPath])) {
                $binary = $zip->getFromName($zipPath);
                if (is_string($binary) && $binary !== '') {
                    $ext = strtolower(pathinfo($zipPath, PATHINFO_EXTENSION));
                    if ($ext === 'jpeg') {
                        $ext = 'jpg';
                    }
                    if (in_array($ext, ['png', 'jpg', 'gif', 'webp', 'svg'], true)) {
                        $storedPath = 'company-documents/images/' . Str::uuid() . '.' . $ext;
                        Storage::disk('public')->put($storedPath, $binary);
                        $publicUrl = Storage::disk('public')->url($storedPath);
                        $relPath = parse_url($publicUrl, PHP_URL_PATH) ?: ('/storage/' . $storedPath);
                        $uploadedMediaCache[$zipPath] = $relPath;
                    }
                }
            }

            if (! empty($uploadedMediaCache[$zipPath])) {
                $imagesHtml .= '<p><img src="' . e($uploadedMediaCache[$zipPath]) . '" alt="Imported image" /></p>';
            }
        }

        $textParts = [];
        foreach ($rNode->childNodes as $child) {
            if (! $child instanceof DOMElement) {
                continue;
            }
            if ($child->localName === 't') {
                $textParts[] = e((string) $child->textContent);
            } elseif ($child->localName === 'br') {
                $textParts[] = '<br>';
            } elseif ($child->localName === 'tab') {
                $textParts[] = '&nbsp;&nbsp;&nbsp;&nbsp;';
            }
        }

        $content = implode('', $textParts);
        if ($content === '') {
            return '';
        }

        $isBold = ($xpath->query('./w:rPr/w:b', $rNode)?->length ?? 0) > 0;
        $isItalic = ($xpath->query('./w:rPr/w:i', $rNode)?->length ?? 0) > 0;
        $isUnderline = ($xpath->query('./w:rPr/w:u', $rNode)?->length ?? 0) > 0;
        $isStrike = ($xpath->query('./w:rPr/w:strike', $rNode)?->length ?? 0) > 0;
        $colorHex = strtoupper(trim((string) ($xpath->query('./w:rPr/w:color/@w:val', $rNode)?->item(0)?->nodeValue ?? '')));

        if ($isStrike) {
            $content = "<s>{$content}</s>";
        }
        if ($isUnderline) {
            $content = "<u>{$content}</u>";
        }
        if ($isItalic) {
            $content = "<em>{$content}</em>";
        }
        if ($isBold) {
            $content = "<strong>{$content}</strong>";
        }
        if (preg_match('/^[0-9A-F]{6}$/', $colorHex) && $colorHex !== '000000' && $colorHex !== 'AUTO') {
            $content = '<span style="color: #' . $colorHex . ';">' . $content . '</span>';
        }

        return $content;
    }

    /**
     * @param  array<string, array{target: string, type: string}>  $rels
     * @param  array<string, string>  $uploadedMediaCache
     */
    protected function renderDocxTableToHtml(
        DOMElement $tblNode,
        DOMXPath $xpath,
        ZipArchive $zip,
        array $rels,
        array &$uploadedMediaCache
    ): string {
        $rowsHtml = '';
        $rowIndex = 0;

        foreach ($xpath->query('./w:tr', $tblNode) ?: [] as $tr) {
            if (! $tr instanceof DOMElement) {
                continue;
            }
            $cellsHtml = '';
            $cellTag = $rowIndex === 0 ? 'th' : 'td';

            foreach ($xpath->query('./w:tc', $tr) ?: [] as $tc) {
                if (! $tc instanceof DOMElement) {
                    continue;
                }
                $colspan = (int) ($xpath->query('./w:tcPr/w:gridSpan/@w:val', $tc)?->item(0)?->nodeValue ?? 1);
                $colspanAttr = $colspan > 1 ? ' colspan="' . $colspan . '"' : '';

                $cellInner = '';
                foreach ($xpath->query('./w:p', $tc) ?: [] as $pNode) {
                    if ($pNode instanceof DOMElement) {
                        $cellInner .= $this->renderDocxParagraphToHtml($pNode, $xpath, $zip, $rels, $uploadedMediaCache, false);
                    }
                }
                $cellsHtml .= "<{$cellTag}{$colspanAttr}>{$cellInner}</{$cellTag}>";
            }

            if ($cellsHtml !== '') {
                $rowsHtml .= "<tr>{$cellsHtml}</tr>";
                $rowIndex++;
            }
        }

        return $rowsHtml !== '' ? "<table><tbody>{$rowsHtml}</tbody></table>" : '';
    }

    protected function columnIndexToLetters(int $index): string
    {
        $letters = '';
        $n = $index + 1;
        while ($n > 0) {
            $rem = ($n - 1) % 26;
            $letters = chr(65 + $rem) . $letters;
            $n = intdiv($n - 1, 26);
        }
        return $letters;
    }

    protected function xmlEscape(string $value): string
    {
        return htmlspecialchars($value, ENT_XML1 | ENT_QUOTES, 'UTF-8');
    }

    /**
     * @return array<string, mixed>
     */
    protected function emptyWorkbook(string $title): array
    {
        return [
            'id' => 'empty_wb',
            'name' => $title,
            'appVersion' => '3.0.0-alpha',
            'locale' => 'enUS',
            'styles' => (object) [],
            'sheetOrder' => ['sheet_1'],
            'sheets' => [
                'sheet_1' => [
                    'id' => 'sheet_1',
                    'name' => 'Sheet1',
                    'rowCount' => 50,
                    'columnCount' => 20,
                    'cellData' => (object) [],
                ],
            ],
        ];
    }
}
