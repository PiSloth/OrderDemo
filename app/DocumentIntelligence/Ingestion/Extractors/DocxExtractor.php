<?php

namespace App\DocumentIntelligence\Ingestion\Extractors;

use App\DocumentIntelligence\Contracts\DocumentExtractorInterface;
use App\DocumentIntelligence\DTOs\ExtractedDocument;
use App\DocumentIntelligence\DTOs\ExtractedPage;
use DOMDocument;
use DOMXPath;
use RuntimeException;
use ZipArchive;

class DocxExtractor implements DocumentExtractorInterface
{
    public function supportedExtensions(): array
    {
        return ['docx'];
    }

    public function extract(string $absoluteFilePath): ExtractedDocument
    {
        if (! is_file($absoluteFilePath)) {
            throw new RuntimeException('DOCX file could not be found for extraction.');
        }

        $zip = new ZipArchive();
        if ($zip->open($absoluteFilePath) !== true) {
            throw new RuntimeException('Invalid or corrupted DOCX archive.');
        }

        $xmlContent = $zip->getFromName('word/document.xml');
        $zip->close();

        if (! is_string($xmlContent) || trim($xmlContent) === '') {
            throw new RuntimeException('DOCX document body could not be read.');
        }

        $dom = new DOMDocument();
        $prevErrors = libxml_use_internal_errors(true);
        $loaded = $dom->loadXML($xmlContent, LIBXML_NONET);
        libxml_clear_errors();
        libxml_use_internal_errors($prevErrors);

        if (! $loaded) {
            throw new RuntimeException('Failed to parse DOCX XML structure.');
        }

        $xpath = new DOMXPath($dom);
        $xpath->registerNamespace('w', 'http://schemas.openxmlformats.org/wordprocessingml/2006/main');

        $sections = [];
        $currentHeading = null;
        $currentParagraphs = [];
        $pageNumber = 1;

        foreach ($xpath->query('//w:body/w:p') ?: [] as $pNode) {
            $styleVal = '';
            $styleNode = $xpath->query('.//w:pPr/w:pStyle/@w:val', $pNode)?->item(0);
            if ($styleNode) {
                $styleVal = (string) $styleNode->nodeValue;
            }

            $textParts = [];
            foreach ($xpath->query('.//w:t', $pNode) ?: [] as $tNode) {
                $textParts[] = (string) $tNode->nodeValue;
            }
            $text = trim(implode('', $textParts));

            if ($xpath->query('.//w:br[@w:type="page"]', $pNode)?->length > 0) {
                if ($currentParagraphs !== []) {
                    $sections[] = new ExtractedPage($pageNumber, $currentHeading, implode("\n", $currentParagraphs));
                    $currentParagraphs = [];
                }
                $pageNumber++;
            }

            if ($text === '') {
                continue;
            }

            if (stripos($styleVal, 'Heading') !== false || stripos($styleVal, 'Title') !== false) {
                if ($currentParagraphs !== []) {
                    $sections[] = new ExtractedPage($pageNumber, $currentHeading, implode("\n", $currentParagraphs));
                    $currentParagraphs = [];
                }
                $currentHeading = mb_substr($text, 0, 240);
                continue;
            }

            $currentParagraphs[] = $text;
        }

        if ($currentParagraphs !== []) {
            $sections[] = new ExtractedPage($pageNumber, $currentHeading, implode("\n", $currentParagraphs));
        }

        if ($sections === []) {
            throw new RuntimeException('No extractable text was found in this DOCX file.');
        }

        return new ExtractedDocument(
            pages: $sections,
            pageCount: $pageNumber,
        );
    }
}
