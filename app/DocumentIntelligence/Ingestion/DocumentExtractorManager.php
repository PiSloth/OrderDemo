<?php

namespace App\DocumentIntelligence\Ingestion;

use App\DocumentIntelligence\Contracts\DocumentExtractorInterface;
use App\DocumentIntelligence\DTOs\ExtractedDocument;
use App\DocumentIntelligence\Ingestion\Extractors\DocxExtractor;
use App\DocumentIntelligence\Ingestion\Extractors\PdfExtractor;
use App\DocumentIntelligence\Ingestion\Extractors\TxtExtractor;
use App\DocumentIntelligence\Ingestion\Extractors\XlsxExtractor;
use InvalidArgumentException;

class DocumentExtractorManager
{
    /** @var array<string, DocumentExtractorInterface> */
    protected array $extractors = [];

    public function __construct(
        PdfExtractor $pdfExtractor,
        DocxExtractor $docxExtractor,
        TxtExtractor $txtExtractor,
        XlsxExtractor $xlsxExtractor,
    ) {
        $this->register($pdfExtractor);
        $this->register($docxExtractor);
        $this->register($txtExtractor);
        $this->register($xlsxExtractor);
    }

    public function register(DocumentExtractorInterface $extractor): void
    {
        foreach ($extractor->supportedExtensions() as $ext) {
            $this->extractors[strtolower($ext)] = $extractor;
        }
    }

    public function supports(string $extension): bool
    {
        return isset($this->extractors[strtolower($extension)]);
    }

    public function extract(string $absoluteFilePath, string $extension): ExtractedDocument
    {
        $key = strtolower($extension);
        if (! isset($this->extractors[$key])) {
            throw new InvalidArgumentException("No text extractor registered for [.{$key}] files.");
        }

        return $this->extractors[$key]->extract($absoluteFilePath);
    }
}
