<?php

namespace App\DocumentIntelligence\Ingestion\Extractors;

use App\DocumentIntelligence\Contracts\DocumentExtractorInterface;
use App\DocumentIntelligence\DTOs\ExtractedDocument;
use App\DocumentIntelligence\DTOs\ExtractedPage;
use DOMDocument;
use DOMXPath;
use RuntimeException;
use ZipArchive;

class XlsxExtractor implements DocumentExtractorInterface
{
    public function supportedExtensions(): array
    {
        return ['xlsx'];
    }

    public function extract(string $absoluteFilePath): ExtractedDocument
    {
        if (! is_file($absoluteFilePath)) {
            throw new RuntimeException('XLSX file could not be found for extraction.');
        }

        $zip = new ZipArchive();
        if ($zip->open($absoluteFilePath) !== true) {
            throw new RuntimeException('Invalid or corrupted XLSX archive.');
        }

        try {
            $sharedStrings = $this->readSharedStrings($zip);
            $sheets = $this->resolveWorksheets($zip);

            $pages = [];
            $sheetIndex = 0;

            foreach ($sheets as $sheet) {
                $sheetIndex++;
                $xml = $zip->getFromName($sheet['path']);
                if (! is_string($xml) || trim($xml) === '') {
                    continue;
                }

                $rowsText = $this->extractSheetRowsText($xml, $sharedStrings);
                if ($rowsText === '') {
                    continue;
                }

                $pages[] = new ExtractedPage(
                    pageNumber: $sheetIndex,
                    sectionTitle: $this->sanitizeUtf8($sheet['name']),
                    text: $rowsText,
                );
            }
        } finally {
            $zip->close();
        }

        if ($pages === []) {
            throw new RuntimeException('No extractable text or cell data was found in this Excel file.');
        }

        return new ExtractedDocument(
            pages: $pages,
            pageCount: max(1, count($pages)),
        );
    }

    /**
     * @return array<int, string>
     */
    protected function readSharedStrings(ZipArchive $zip): array
    {
        $xml = $zip->getFromName('xl/sharedStrings.xml');
        if (! is_string($xml) || trim($xml) === '') {
            return [];
        }

        $dom = $this->loadXml($xml);
        if (! $dom) {
            return [];
        }

        $xpath = new DOMXPath($dom);
        $xpath->registerNamespace('s', 'http://schemas.openxmlformats.org/spreadsheetml/2006/main');

        $strings = [];
        foreach ($xpath->query('//s:si') ?: [] as $siNode) {
            $parts = [];
            foreach ($xpath->query('.//s:t', $siNode) ?: [] as $tNode) {
                $parts[] = (string) $tNode->nodeValue;
            }
            $strings[] = $this->sanitizeUtf8(implode('', $parts));
        }

        return $strings;
    }

    /**
     * Resolve ordered worksheet names and archive paths from xl/workbook.xml + xl/_rels/workbook.xml.rels.
     *
     * @return array<int, array{name: string, path: string}>
     */
    protected function resolveWorksheets(ZipArchive $zip): array
    {
        $relsMap = [];
        $relsXml = $zip->getFromName('xl/_rels/workbook.xml.rels');
        if (is_string($relsXml) && trim($relsXml) !== '') {
            $relsDom = $this->loadXml($relsXml);
            if ($relsDom) {
                $relsXpath = new DOMXPath($relsDom);
                $relsXpath->registerNamespace('r', 'http://schemas.openxmlformats.org/package/2006/relationships');
                foreach ($relsXpath->query('//r:Relationship') ?: [] as $rel) {
                    $id = (string) $rel->attributes?->getNamedItem('Id')?->nodeValue;
                    $target = (string) $rel->attributes?->getNamedItem('Target')?->nodeValue;
                    if ($id !== '' && $target !== '') {
                        $normalized = ltrim($target, '/');
                        if (! str_starts_with($normalized, 'xl/')) {
                            $normalized = 'xl/' . ltrim($normalized, './');
                        }
                        $relsMap[$id] = $normalized;
                    }
                }
            }
        }

        $sheets = [];
        $wbXml = $zip->getFromName('xl/workbook.xml');
        if (is_string($wbXml) && trim($wbXml) !== '') {
            $wbDom = $this->loadXml($wbXml);
            if ($wbDom) {
                $wbXpath = new DOMXPath($wbDom);
                $wbXpath->registerNamespace('s', 'http://schemas.openxmlformats.org/spreadsheetml/2006/main');
                $wbXpath->registerNamespace('r', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships');

                foreach ($wbXpath->query('//s:sheets/s:sheet') ?: [] as $sheetNode) {
                    $name = (string) ($sheetNode->attributes?->getNamedItem('name')?->nodeValue ?: 'Sheet');
                    $rId = (string) ($sheetNode->getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id'));
                    $path = $relsMap[$rId] ?? null;
                    if ($path && $zip->locateName($path) !== false) {
                        $sheets[] = ['name' => $name, 'path' => $path];
                    }
                }
            }
        }

        // Fallback: enumerate xl/worksheets/sheet*.xml directly if workbook.xml didn't map them
        if ($sheets === []) {
            for ($i = 0; $i < $zip->numFiles; $i++) {
                $entry = (string) $zip->getNameIndex($i);
                if (preg_match('#^xl/worksheets/sheet(\d+)\.xml$#i', $entry, $m)) {
                    $sheets[] = ['name' => 'Sheet ' . $m[1], 'path' => $entry];
                }
            }
            usort($sheets, static fn ($a, $b) => strnatcasecmp($a['path'], $b['path']));
        }

        return $sheets;
    }

    /**
     * @param  array<int, string>  $sharedStrings
     */
    protected function extractSheetRowsText(string $xml, array $sharedStrings): string
    {
        $dom = $this->loadXml($xml);
        if (! $dom) {
            return '';
        }

        $xpath = new DOMXPath($dom);
        $xpath->registerNamespace('s', 'http://schemas.openxmlformats.org/spreadsheetml/2006/main');

        $lines = [];
        foreach ($xpath->query('//s:sheetData/s:row') ?: [] as $rowNode) {
            $cellValues = [];
            foreach ($xpath->query('./s:c', $rowNode) ?: [] as $cellNode) {
                $type = (string) ($cellNode->attributes?->getNamedItem('t')?->nodeValue ?? '');
                $value = '';

                if ($type === 's') {
                    $idxNode = $xpath->query('./s:v', $cellNode)?->item(0);
                    $idx = $idxNode !== null ? (int) trim((string) $idxNode->nodeValue) : -1;
                    $value = $sharedStrings[$idx] ?? '';
                } elseif ($type === 'inlineStr') {
                    $parts = [];
                    foreach ($xpath->query('.//s:t', $cellNode) ?: [] as $tNode) {
                        $parts[] = (string) $tNode->nodeValue;
                    }
                    $value = implode('', $parts);
                } elseif ($type === 'b') {
                    $vNode = $xpath->query('./s:v', $cellNode)?->item(0);
                    $value = trim((string) ($vNode?->nodeValue ?? '')) === '1' ? 'TRUE' : 'FALSE';
                } else {
                    $vNode = $xpath->query('./s:v', $cellNode)?->item(0);
                    $value = $vNode !== null ? (string) $vNode->nodeValue : '';
                }

                $clean = trim(preg_replace('/\s+/u', ' ', $this->sanitizeUtf8($value)) ?? $value);
                if ($clean !== '') {
                    $cellValues[] = $clean;
                }
            }

            if ($cellValues !== []) {
                $lines[] = implode(' | ', $cellValues);
            }
        }

        return implode("\n", $lines);
    }

    protected function loadXml(string $xml): ?DOMDocument
    {
        $dom = new DOMDocument();
        $prev = libxml_use_internal_errors(true);
        $loaded = $dom->loadXML($xml, LIBXML_NONET);
        libxml_clear_errors();
        libxml_use_internal_errors($prev);

        return $loaded ? $dom : null;
    }

    protected function sanitizeUtf8(string $text): string
    {
        if ($text === '') {
            return '';
        }

        if (function_exists('iconv')) {
            $cleaned = @iconv('UTF-8', 'UTF-8//IGNORE', $text);
            if ($cleaned !== false) {
                $text = $cleaned;
            }
        }

        if (! mb_check_encoding($text, 'UTF-8')) {
            $text = mb_scrub($text, 'UTF-8');
        }

        $text = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]+/', '', $text) ?? $text;

        return str_replace("\u{FFFD}", '', $text);
    }
}
