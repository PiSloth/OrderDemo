<?php

namespace App\DocumentIntelligence\Conversion;

use DOMDocument;
use DOMElement;
use DOMNode;
use Illuminate\Support\Facades\Storage;
use RuntimeException;
use ZipArchive;

class HtmlToDocxConverter
{
    /**
     * Maximum image width in EMUs (~6.27 inches for A4 with 1-inch margins).
     */
    protected const MAX_IMAGE_WIDTH_EMU = 5733000;

    protected const MAX_IMAGE_HEIGHT_EMU = 7600000;

    protected const EMU_PER_PIXEL = 9525;

    /**
     * Convert sanitized HTML (including Quill rich-text markup & images) into a valid .docx binary.
     *
     * @return array{
     *     binary: string,
     *     embedded_images: int,
     *     warnings: array<int, string>
     * }
     */
    public function convert(string $html, string $title = 'Document', bool $prependTitleIfMissingHeading = true): array
    {
        $state = [
            'nextRelId' => 2, // rId1 is word/styles.xml
            'nextDocPrId' => 1,
            'rels' => [],
            'media' => [],
            'imageExtensions' => [],
            'warnings' => [],
        ];

        $bodyXml = $this->htmlToWordprocessingMl($html, $title, $prependTitleIfMissingHeading, $state);

        $tmpFile = tempnam(sys_get_temp_dir(), 'stt_html2docx_');
        if ($tmpFile === false) {
            throw new RuntimeException('Unable to allocate temporary file for DOCX conversion.');
        }
        @chmod($tmpFile, 0600);

        try {
            $zip = new ZipArchive;
            if ($zip->open($tmpFile, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
                throw new RuntimeException('Unable to create DOCX archive.');
            }

            $zip->addFromString('[Content_Types].xml', $this->buildContentTypesXml($state['imageExtensions']));
            $zip->addFromString('_rels/.rels', $this->buildRootRelsXml());
            $zip->addFromString('word/_rels/document.xml.rels', $this->buildDocumentRelsXml($state['rels']));
            $zip->addFromString('word/styles.xml', $this->buildStylesXml());
            $zip->addFromString('word/document.xml', $this->buildDocumentXml($bodyXml));

            foreach ($state['media'] as $mediaPath => $binary) {
                $zip->addFromString($mediaPath, $binary);
            }

            $zip->close();

            return [
                'binary' => (string) file_get_contents($tmpFile),
                'embedded_images' => count($state['media']),
                'warnings' => $state['warnings'],
            ];
        } finally {
            @unlink($tmpFile);
        }
    }

    /**
     * @param  array<string, mixed>  $state
     */
    protected function htmlToWordprocessingMl(string $html, string $title, bool $prependTitleIfMissingHeading, array &$state): string
    {
        $trimmed = trim($html);
        if ($trimmed === '') {
            return '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t xml:space="preserve">'
                . $this->xmlEscape($title)
                . '</w:t></w:r></w:p>';
        }

        $dom = new DOMDocument('1.0', 'UTF-8');
        $prev = libxml_use_internal_errors(true);
        $dom->loadHTML(
            '<?xml encoding="utf-8" ?><body>' . $trimmed . '</body>',
            LIBXML_HTML_NOIMPLIED | LIBXML_HTML_NODEFDTD
        );
        libxml_clear_errors();
        libxml_use_internal_errors($prev);

        $body = $dom->getElementsByTagName('body')->item(0);
        if (! $body) {
            return '<w:p><w:r><w:t xml:space="preserve">' . $this->xmlEscape(strip_tags($trimmed)) . '</w:t></w:r></w:p>';
        }

        $xml = '';

        if ($prependTitleIfMissingHeading && trim($title) !== '' && ! $this->startsWithHeading($body)) {
            $xml .= '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">'
                . $this->xmlEscape($title)
                . '</w:t></w:r></w:p>';
        }

        foreach ($body->childNodes as $child) {
            $xml .= $this->renderBlockNode($child, $state);
        }

        return $xml !== '' ? $xml : '<w:p/>';
    }

    protected function startsWithHeading(DOMElement $body): bool
    {
        foreach ($body->childNodes as $child) {
            if ($child->nodeType === XML_TEXT_NODE && trim((string) $child->nodeValue) === '') {
                continue;
            }
            if ($child instanceof DOMElement) {
                return in_array(strtolower($child->tagName), ['h1', 'h2'], true);
            }
            break;
        }

        return false;
    }

    /**
     * @param  array<string, mixed>  $state
     */
    protected function renderBlockNode(DOMNode $node, array &$state, int $listDepth = 0): string
    {
        if ($node->nodeType === XML_TEXT_NODE) {
            $text = trim((string) ($node->nodeValue ?? ''));

            return $text !== ''
                ? '<w:p><w:r><w:t xml:space="preserve">' . $this->xmlEscape($text) . '</w:t></w:r></w:p>'
                : '';
        }

        if (! $node instanceof DOMElement) {
            return '';
        }

        $tag = strtolower($node->tagName);

        if (in_array($tag, ['script', 'style', 'noscript'], true)) {
            return '';
        }

        if (in_array($tag, ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'], true)) {
            $level = min(3, (int) substr($tag, 1));
            $style = 'Heading' . $level;
            $alignXml = $this->extractAlignmentXml($node);
            $runs = $this->renderInlineRuns($node, ['b' => true], $state);

            return '<w:p><w:pPr><w:pStyle w:val="' . $style . '"/>' . $alignXml . '</w:pPr>'
                . ($runs !== '' ? $runs : '<w:r><w:t></w:t></w:r>')
                . '</w:p>';
        }

        if ($tag === 'p' || $tag === 'blockquote') {
            $indent = $this->extractQuillIndentLevel($node);
            $leftDxa = $tag === 'blockquote' ? 720 : ($indent * 360);
            $indXml = $leftDxa > 0 ? '<w:ind w:left="' . $leftDxa . '"/>' : '';
            $alignXml = $this->extractAlignmentXml($node);
            $pBdr = $tag === 'blockquote'
                ? '<w:pBdr><w:left w:val="single" w:sz="12" w:space="8" w:color="CBD5E1"/></w:pBdr>'
                : '';

            $runs = $this->renderInlineRuns($node, $this->extractInlineFormatFromElement($node, []), $state);

            return '<w:p><w:pPr>' . $indXml . $alignXml . $pBdr . '<w:spacing w:after="120"/></w:pPr>'
                . ($runs !== '' ? $runs : '<w:r><w:t></w:t></w:r>')
                . '</w:p>';
        }

        if ($tag === 'pre') {
            $rawText = (string) ($node->textContent ?? '');
            $lines = preg_split('/\r\n|\r|\n/', $rawText) ?: [''];
            $xml = '';
            foreach ($lines as $line) {
                $xml .= '<w:p><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F8FAFC"/>'
                    . '<w:ind w:left="240"/><w:spacing w:after="40"/></w:pPr>'
                    . '<w:r><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="19"/></w:rPr>'
                    . '<w:t xml:space="preserve">' . $this->xmlEscape($line) . '</w:t></w:r></w:p>';
            }

            return $xml;
        }

        if ($tag === 'ul' || $tag === 'ol') {
            $xml = '';
            $idx = 1;
            foreach ($node->childNodes as $li) {
                if (! ($li instanceof DOMElement) || strtolower($li->tagName) !== 'li') {
                    continue;
                }

                $qlIndent = $this->extractQuillIndentLevel($li);
                $depth = max($listDepth, $qlIndent);
                $leftDxa = 360 * ($depth + 1);
                $alignXml = $this->extractAlignmentXml($li);
                $prefix = $tag === 'ol' ? "{$idx}. " : '• ';

                $nestedXml = '';
                $inlineRuns = '<w:r><w:t xml:space="preserve">' . $this->xmlEscape($prefix) . '</w:t></w:r>';

                foreach ($li->childNodes as $liChild) {
                    if ($liChild instanceof DOMElement && in_array(strtolower($liChild->tagName), ['ul', 'ol'], true)) {
                        $nestedXml .= $this->renderBlockNode($liChild, $state, $depth + 1);
                    } else {
                        $inlineRuns .= $this->renderSingleInlineNode($liChild, [], $state);
                    }
                }

                $xml .= '<w:p><w:pPr><w:ind w:left="' . $leftDxa . '"/>' . $alignXml . '<w:spacing w:after="80"/></w:pPr>'
                    . $inlineRuns . '</w:p>' . $nestedXml;
                $idx++;
            }

            return $xml;
        }

        if ($tag === 'table') {
            return $this->renderTable($node, $state);
        }

        if ($tag === 'img') {
            $imgRun = $this->renderImageRun($node, $state);

            return $imgRun !== ''
                ? '<w:p><w:pPr><w:spacing w:after="120"/></w:pPr>' . $imgRun . '</w:p>'
                : '';
        }

        if ($tag === 'hr') {
            return '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="CBD5E1"/></w:pBdr></w:pPr></w:p>';
        }

        // Container elements (div, section, article, quill-better-table-wrapper, etc.)
        $hasBlockChild = false;
        foreach ($node->childNodes as $child) {
            if ($child instanceof DOMElement && in_array(strtolower($child->tagName), [
                'p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'table', 'blockquote', 'pre', 'hr', 'section', 'article',
            ], true)) {
                $hasBlockChild = true;
                break;
            }
        }

        if (! $hasBlockChild) {
            $runs = $this->renderInlineRuns($node, $this->extractInlineFormatFromElement($node, []), $state);

            return $runs !== ''
                ? '<w:p><w:pPr>' . $this->extractAlignmentXml($node) . '<w:spacing w:after="120"/></w:pPr>' . $runs . '</w:p>'
                : '';
        }

        $xml = '';
        foreach ($node->childNodes as $child) {
            $xml .= $this->renderBlockNode($child, $state, $listDepth);
        }

        return $xml;
    }

    /**
     * @param  array<string, mixed>  $state
     */
    protected function renderTable(DOMElement $table, array &$state): string
    {
        $rowsXml = '';
        foreach ($table->getElementsByTagName('tr') as $tr) {
            $cellsXml = '';
            foreach ($tr->childNodes as $cell) {
                if (! ($cell instanceof DOMElement) || ! in_array(strtolower($cell->tagName), ['td', 'th'], true)) {
                    continue;
                }

                $isHeader = strtolower($cell->tagName) === 'th';
                $colspan = max(1, (int) $cell->getAttribute('colspan'));
                $gridSpan = $colspan > 1 ? '<w:gridSpan w:val="' . $colspan . '"/>' : '';
                $shd = $isHeader ? '<w:shd w:val="clear" w:color="auto" w:fill="F1F5F9"/>' : '';

                $cellParagraphs = '';
                $hasParagraph = false;
                foreach ($cell->childNodes as $cellChild) {
                    if ($cellChild instanceof DOMElement && in_array(strtolower($cellChild->tagName), ['p', 'div', 'ul', 'ol'], true)) {
                        $hasParagraph = true;
                        $cellParagraphs .= $this->renderBlockNode($cellChild, $state);
                    }
                }

                if (! $hasParagraph) {
                    $runs = $this->renderInlineRuns($cell, $isHeader ? ['b' => true] : [], $state);
                    $cellParagraphs = '<w:p>' . ($runs !== '' ? $runs : '<w:r><w:t></w:t></w:r>') . '</w:p>';
                }

                $cellsXml .= '<w:tc><w:tcPr>' . $gridSpan . $shd
                    . '<w:tcMar><w:top w:w="80" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/>'
                    . '<w:left w:w="120" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tcMar></w:tcPr>'
                    . $cellParagraphs . '</w:tc>';
            }

            if ($cellsXml !== '') {
                $rowsXml .= '<w:tr>' . $cellsXml . '</w:tr>';
            }
        }

        if ($rowsXml === '') {
            return '';
        }

        return '<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>'
            . '<w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>'
            . '<w:left w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>'
            . '<w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>'
            . '<w:right w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>'
            . '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>'
            . '<w:insideV w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>'
            . '</w:tblBorders></w:tblPr>' . $rowsXml . '</w:tbl><w:p/>';
    }

    /**
     * @param  array<string, mixed>  $format
     * @param  array<string, mixed>  $state
     */
    protected function renderInlineRuns(DOMNode $node, array $format, array &$state): string
    {
        $xml = '';
        foreach ($node->childNodes as $child) {
            $xml .= $this->renderSingleInlineNode($child, $format, $state);
        }

        return $xml;
    }

    /**
     * @param  array<string, mixed>  $format
     * @param  array<string, mixed>  $state
     */
    protected function renderSingleInlineNode(DOMNode $child, array $format, array &$state): string
    {
        if ($child->nodeType === XML_TEXT_NODE) {
            $text = (string) ($child->nodeValue ?? '');
            if ($text === '') {
                return '';
            }

            $rPr = $this->buildRunPropertiesXml($format);

            return '<w:r>' . $rPr . '<w:t xml:space="preserve">' . $this->xmlEscape($text) . '</w:t></w:r>';
        }

        if (! $child instanceof DOMElement) {
            return '';
        }

        $tag = strtolower($child->tagName);

        if ($tag === 'br') {
            return '<w:r><w:br/></w:r>';
        }

        if ($tag === 'img') {
            return $this->renderImageRun($child, $state);
        }

        if ($tag === 'a') {
            $href = trim($child->getAttribute('href'));
            $linkFormat = array_merge($format, ['u' => true, 'color' => '2563EB']);
            $innerRuns = $this->renderInlineRuns($child, $linkFormat, $state);
            if ($innerRuns === '') {
                return '';
            }

            if ($href !== '' && preg_match('/^https?:\/\//i', $href)) {
                $rId = 'rId' . $state['nextRelId']++;
                $state['rels'][] = [
                    'id' => $rId,
                    'type' => 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink',
                    'target' => $href,
                    'targetMode' => 'External',
                ];

                return '<w:hyperlink r:id="' . $rId . '">' . $innerRuns . '</w:hyperlink>';
            }

            return $innerRuns;
        }

        $nextFormat = $this->extractInlineFormatFromElement($child, $format);

        return $this->renderInlineRuns($child, $nextFormat, $state);
    }

    /**
     * @param  array<string, mixed>  $format
     * @return array<string, mixed>
     */
    protected function extractInlineFormatFromElement(DOMElement $el, array $format): array
    {
        $tag = strtolower($el->tagName);
        $next = $format;

        if ($tag === 'strong' || $tag === 'b') {
            $next['b'] = true;
        } elseif ($tag === 'em' || $tag === 'i') {
            $next['i'] = true;
        } elseif ($tag === 'u') {
            $next['u'] = true;
        } elseif (in_array($tag, ['s', 'del', 'strike'], true)) {
            $next['strike'] = true;
        } elseif ($tag === 'code') {
            $next['code'] = true;
        }

        $style = $el->getAttribute('style');
        if ($style !== '') {
            if (preg_match('/(?:^|;)\s*color\s*:\s*([^;]+)/i', $style, $m)) {
                $hex = $this->parseCssColorToHex($m[1]);
                if ($hex !== null) {
                    $next['color'] = $hex;
                }
            }
            if (preg_match('/(?:^|;)\s*font-weight\s*:\s*(bold|[6-9]00)/i', $style)) {
                $next['b'] = true;
            }
            if (preg_match('/(?:^|;)\s*font-style\s*:\s*italic/i', $style)) {
                $next['i'] = true;
            }
            if (preg_match('/(?:^|;)\s*text-decoration[^:]*:\s*[^;]*underline/i', $style)) {
                $next['u'] = true;
            }
            if (preg_match('/(?:^|;)\s*text-decoration[^:]*:\s*[^;]*line-through/i', $style)) {
                $next['strike'] = true;
            }
        }

        return $next;
    }

    /**
     * @param  array<string, mixed>  $format
     */
    protected function buildRunPropertiesXml(array $format): string
    {
        $rPr = '';
        if (! empty($format['b'])) {
            $rPr .= '<w:b/>';
        }
        if (! empty($format['i'])) {
            $rPr .= '<w:i/>';
        }
        if (! empty($format['u'])) {
            $rPr .= '<w:u w:val="single"/>';
        }
        if (! empty($format['strike'])) {
            $rPr .= '<w:strike/>';
        }
        if (! empty($format['color']) && is_string($format['color'])) {
            $rPr .= '<w:color w:val="' . $this->xmlEscape($format['color']) . '"/>';
        }
        if (! empty($format['code'])) {
            $rPr .= '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:shd w:val="clear" w:color="auto" w:fill="F1F5F9"/>';
        }

        return $rPr !== '' ? '<w:rPr>' . $rPr . '</w:rPr>' : '';
    }

    /**
     * @param  array<string, mixed>  $state
     */
    protected function renderImageRun(DOMElement $img, array &$state): string
    {
        $src = trim($img->getAttribute('src'));
        if ($src === '') {
            return '';
        }

        $resolved = $this->resolveImageBinary($src);
        if ($resolved === null) {
            $state['warnings'][] = 'Skipped unresolved image: ' . mb_substr($src, 0, 120);

            return '';
        }

        [$binary, $ext] = $resolved;

        $imgInfo = @getimagesizefromstring($binary);
        $pxWidth = is_array($imgInfo) && ! empty($imgInfo[0]) ? (int) $imgInfo[0] : 480;
        $pxHeight = is_array($imgInfo) && ! empty($imgInfo[1]) ? (int) $imgInfo[1] : 320;

        $cx = $pxWidth * self::EMU_PER_PIXEL;
        $cy = $pxHeight * self::EMU_PER_PIXEL;

        if ($cx > self::MAX_IMAGE_WIDTH_EMU && $cx > 0) {
            $ratio = self::MAX_IMAGE_WIDTH_EMU / $cx;
            $cx = self::MAX_IMAGE_WIDTH_EMU;
            $cy = (int) round($cy * $ratio);
        }
        if ($cy > self::MAX_IMAGE_HEIGHT_EMU && $cy > 0) {
            $ratio = self::MAX_IMAGE_HEIGHT_EMU / $cy;
            $cy = self::MAX_IMAGE_HEIGHT_EMU;
            $cx = (int) round($cx * $ratio);
        }

        $cx = max(95250, $cx);
        $cy = max(95250, $cy);

        $mediaIdx = count($state['media']) + 1;
        $mediaName = "image{$mediaIdx}.{$ext}";
        $mediaPath = "word/media/{$mediaName}";
        $rId = 'rId' . $state['nextRelId']++;
        $docPrId = $state['nextDocPrId']++;

        $state['media'][$mediaPath] = $binary;
        $state['imageExtensions'][$ext] = true;
        $state['rels'][] = [
            'id' => $rId,
            'type' => 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
            'target' => "media/{$mediaName}",
        ];

        $alt = $this->xmlEscape(trim($img->getAttribute('alt')) ?: $mediaName);

        return '<w:r><w:drawing>'
            . '<wp:inline distT="0" distB="0" distL="0" distR="0">'
            . '<wp:extent cx="' . $cx . '" cy="' . $cy . '"/>'
            . '<wp:docPr id="' . $docPrId . '" name="' . $alt . '"/>'
            . '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'
            . '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'
            . '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">'
            . '<pic:nvPicPr><pic:cNvPr id="' . $docPrId . '" name="' . $alt . '"/><pic:cNvPicPr/></pic:nvPicPr>'
            . '<pic:blipFill><a:blip r:embed="' . $rId . '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'
            . '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' . $cx . '" cy="' . $cy . '"/></a:xfrm>'
            . '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>'
            . '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
    }

    /**
     * Resolve local public-disk images or inline data:image/* base64 images.
     *
     * @return array{0: string, 1: string}|null
     */
    protected function resolveImageBinary(string $src): ?array
    {
        // 1. Data URI (data:image/png;base64,...)
        if (preg_match('/^data:image\/(png|jpe?g|gif|webp);base64,(.+)$/is', $src, $m)) {
            $binary = base64_decode($m[2], true);
            if ($binary === false || $binary === '') {
                return null;
            }
            $ext = strtolower($m[1]) === 'jpeg' ? 'jpg' : strtolower($m[1]);

            return [$binary, $ext];
        }

        // 2. Local storage URL (/storage/... or https://host/storage/...)
        $path = parse_url($src, PHP_URL_PATH);
        if (! is_string($path) || $path === '') {
            return null;
        }

        $decodedPath = ltrim(urldecode($path), '/');
        if (str_starts_with($decodedPath, 'storage/')) {
            $relative = substr($decodedPath, strlen('storage/'));
            if ($relative !== '' && Storage::disk('public')->exists($relative)) {
                $binary = Storage::disk('public')->get($relative);
                $ext = strtolower(pathinfo($relative, PATHINFO_EXTENSION));
                if ($ext === 'jpeg') {
                    $ext = 'jpg';
                }
                if (in_array($ext, ['png', 'jpg', 'gif', 'webp'], true) && $binary !== '') {
                    return [$binary, $ext];
                }
            }
        }

        // 3. Direct public/ path fallback
        $publicFull = public_path($decodedPath);
        if (is_file($publicFull) && str_starts_with(realpath($publicFull) ?: '', realpath(public_path()) ?: '')) {
            $ext = strtolower(pathinfo($publicFull, PATHINFO_EXTENSION));
            if ($ext === 'jpeg') {
                $ext = 'jpg';
            }
            if (in_array($ext, ['png', 'jpg', 'gif', 'webp'], true)) {
                $binary = (string) file_get_contents($publicFull);
                if ($binary !== '') {
                    return [$binary, $ext];
                }
            }
        }

        return null;
    }

    protected function extractAlignmentXml(DOMElement $el): string
    {
        $class = $el->getAttribute('class');
        $style = $el->getAttribute('style');
        $align = null;

        if (preg_match('/\bql-align-(center|right|justify)\b/i', $class, $m)) {
            $align = strtolower($m[1]);
        } elseif (preg_match('/text-align\s*:\s*(left|center|right|justify)/i', $style, $m)) {
            $align = strtolower($m[1]);
        }

        if ($align === 'justify') {
            $align = 'both';
        }

        return in_array($align, ['left', 'center', 'right', 'both'], true)
            ? '<w:jc w:val="' . $align . '"/>'
            : '';
    }

    protected function extractQuillIndentLevel(DOMElement $el): int
    {
        $class = $el->getAttribute('class');
        if (preg_match('/\bql-indent-([1-8])\b/i', $class, $m)) {
            return (int) $m[1];
        }

        return 0;
    }

    protected function parseCssColorToHex(string $raw): ?string
    {
        $raw = trim($raw);
        if (preg_match('/^#([0-9a-f]{6})$/i', $raw, $m)) {
            return strtoupper($m[1]);
        }
        if (preg_match('/^#([0-9a-f]{3})$/i', $raw, $m)) {
            $c = $m[1];

            return strtoupper($c[0] . $c[0] . $c[1] . $c[1] . $c[2] . $c[2]);
        }
        if (preg_match('/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i', $raw, $m)) {
            $r = min(255, max(0, (int) $m[1]));
            $g = min(255, max(0, (int) $m[2]));
            $b = min(255, max(0, (int) $m[3]));

            return sprintf('%02X%02X%02X', $r, $g, $b);
        }

        return null;
    }

    /**
     * @param  array<string, bool>  $imageExtensions
     */
    protected function buildContentTypesXml(array $imageExtensions): string
    {
        $mimeMap = [
            'png' => 'image/png',
            'jpg' => 'image/jpeg',
            'gif' => 'image/gif',
            'webp' => 'image/webp',
        ];

        $extXml = '';
        foreach (array_keys($imageExtensions) as $ext) {
            if (isset($mimeMap[$ext])) {
                $extXml .= '<Default Extension="' . $ext . '" ContentType="' . $mimeMap[$ext] . '"/>';
            }
        }

        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            . '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            . '<Default Extension="xml" ContentType="application/xml"/>'
            . $extXml
            . '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
            . '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
            . '</Types>';
    }

    protected function buildRootRelsXml(): string
    {
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            . '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
            . '</Relationships>';
    }

    /**
     * @param  array<int, array<string, string>>  $extraRels
     */
    protected function buildDocumentRelsXml(array $extraRels): string
    {
        $relsXml = '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>';

        foreach ($extraRels as $rel) {
            $mode = ! empty($rel['targetMode']) ? ' TargetMode="' . $this->xmlEscape($rel['targetMode']) . '"' : '';
            $relsXml .= '<Relationship Id="' . $this->xmlEscape($rel['id'])
                . '" Type="' . $this->xmlEscape($rel['type'])
                . '" Target="' . $this->xmlEscape($rel['target']) . '"' . $mode . '/>';
        }

        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            . $relsXml
            . '</Relationships>';
    }

    protected function buildStylesXml(): string
    {
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            . '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Pyidaungsu" w:hAnsi="Pyidaungsu" w:cs="Pyidaungsu" w:eastAsia="Pyidaungsu"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults>'
            . '<w:style w:type="paragraph" w:default="1" w:styleId="Normal">'
            . '<w:name w:val="Normal"/>'
            . '<w:rPr><w:rFonts w:ascii="Pyidaungsu" w:hAnsi="Pyidaungsu" w:cs="Pyidaungsu" w:eastAsia="Pyidaungsu"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr>'
            . '</w:style>'
            . '<w:style w:type="paragraph" w:styleId="Heading1">'
            . '<w:name w:val="heading 1"/><w:pPr><w:spacing w:before="240" w:after="120"/></w:pPr>'
            . '<w:rPr><w:rFonts w:ascii="Pyidaungsu" w:hAnsi="Pyidaungsu" w:cs="Pyidaungsu" w:eastAsia="Pyidaungsu"/><w:b/><w:sz w:val="36"/><w:szCs w:val="36"/><w:color w:val="1E293B"/></w:rPr>'
            . '</w:style>'
            . '<w:style w:type="paragraph" w:styleId="Heading2">'
            . '<w:name w:val="heading 2"/><w:pPr><w:spacing w:before="200" w:after="80"/></w:pPr>'
            . '<w:rPr><w:rFonts w:ascii="Pyidaungsu" w:hAnsi="Pyidaungsu" w:cs="Pyidaungsu" w:eastAsia="Pyidaungsu"/><w:b/><w:sz w:val="28"/><w:szCs w:val="28"/><w:color w:val="334155"/></w:rPr>'
            . '</w:style>'
            . '<w:style w:type="paragraph" w:styleId="Heading3">'
            . '<w:name w:val="heading 3"/><w:pPr><w:spacing w:before="160" w:after="60"/></w:pPr>'
            . '<w:rPr><w:rFonts w:ascii="Pyidaungsu" w:hAnsi="Pyidaungsu" w:cs="Pyidaungsu" w:eastAsia="Pyidaungsu"/><w:b/><w:sz w:val="24"/><w:szCs w:val="24"/><w:color w:val="475569"/></w:rPr>'
            . '</w:style>'
            . '</w:styles>';
    }

    protected function buildDocumentXml(string $bodyXml): string
    {
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
            . ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
            . ' xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">'
            . '<w:body>' . $bodyXml
            . '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>'
            . '</w:body></w:document>';
    }

    protected function xmlEscape(string $value): string
    {
        return htmlspecialchars($value, ENT_XML1 | ENT_QUOTES, 'UTF-8');
    }
}
