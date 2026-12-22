import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

const hasComplexUnicode = (text) => /[^\x00-\x7F]/.test(String(text || ''));

const ensurePyidaungsuFontLoaded = async () => {
    try {
        if (typeof document !== 'undefined' && document.fonts && document.fonts.load) {
            await Promise.all([
                document.fonts.load('14px Pyidaungsu'),
                document.fonts.load('bold 14px Pyidaungsu'),
            ]);
            await document.fonts.ready;
        }
    } catch (e) {
        console.warn('Pyidaungsu font load check warning:', e);
    }
};

const tokenizeForMyanmarWrap = (paragraph) => {
    if (!paragraph) return [''];
    if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
        try {
            const segmenter = new Intl.Segmenter('my', { granularity: 'word' });
            const tokens = [];
            for (const seg of segmenter.segment(paragraph)) {
                tokens.push(seg.segment);
            }
            if (tokens.length > 0) return tokens;
        } catch {
            // Fallback below
        }
    }
    return paragraph
        .split(/( +|(?=[\u1000-\u1021\u1023-\u102A\u103F\u1040-\u104F])(?<![\u1031\u1039\u103A]))/g)
        .filter(Boolean);
};

const renderUnicodeTextBlockToPng = (
    text,
    {
        fontSizePt = 9,
        maxWidthMm = 170,
        color = '#0f172a',
        fontWeight = 'normal',
        lineHeightMultiplier = 1.65,
    } = {}
) => {
    const PX_PER_MM = 96 / 25.4;
    const MM_PER_PX = 25.4 / 96;
    const SCALE = 4; // 384 DPI print quality

    const fontSizePx = fontSizePt * (96 / 72);
    const maxWidthPx = Math.max(24, maxWidthMm * PX_PER_MM);
    const fontSpec = `${fontWeight} ${fontSizePx}px 'Pyidaungsu', 'Padauk', 'Myanmar Text', 'Segoe UI', Arial, sans-serif`;

    const measureCanvas = document.createElement('canvas');
    const measureCtx = measureCanvas.getContext('2d');
    measureCtx.font = fontSpec;

    const paragraphs = String(text || '').split('\n');
    const wrappedLines = [];

    for (const para of paragraphs) {
        const trimmedPara = para.trim();
        if (!trimmedPara) {
            wrappedLines.push('');
            continue;
        }

        const spaceTokens = trimmedPara.split(/( +)/).filter(Boolean);
        const fineTokens = [];
        for (const st of spaceTokens) {
            if (measureCtx.measureText(st).width > maxWidthPx * 0.65 && !/^ +$/.test(st)) {
                fineTokens.push(...tokenizeForMyanmarWrap(st));
            } else {
                fineTokens.push(st);
            }
        }

        let currentLine = '';
        for (const token of fineTokens) {
            const candidate = currentLine ? currentLine + token : token.trimStart();
            if (!candidate) continue;

            if (measureCtx.measureText(candidate).width <= maxWidthPx || !currentLine) {
                currentLine = candidate;
            } else {
                wrappedLines.push(currentLine.trimEnd());
                currentLine = token.trimStart();
            }
        }
        if (currentLine) {
            wrappedLines.push(currentLine.trimEnd());
        }
    }

    if (wrappedLines.length === 0) wrappedLines.push('');

    const lineHeightPx = Math.ceil(fontSizePx * lineHeightMultiplier);
    const topPadPx = Math.ceil(fontSizePx * 0.35);
    const bottomPadPx = Math.ceil(fontSizePx * 0.45);
    const totalHeightPx = wrappedLines.length * lineHeightPx + topPadPx + bottomPadPx;

    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(maxWidthPx * SCALE);
    canvas.height = Math.ceil(totalHeightPx * SCALE);

    const ctx = canvas.getContext('2d');
    ctx.scale(SCALE, SCALE);
    ctx.font = fontSpec;
    ctx.fillStyle = color;
    ctx.textBaseline = 'alphabetic';

    wrappedLines.forEach((line, idx) => {
        if (!line) return;
        const baselineY = topPadPx + idx * lineHeightPx + fontSizePx * 1.05;
        ctx.fillText(line, 0, baselineY);
    });

    return {
        dataUrl: canvas.toDataURL('image/png'),
        widthMm: maxWidthMm,
        heightMm: totalHeightPx * MM_PER_PX,
        lineCount: wrappedLines.length,
    };
};

const drawTextSmart = (doc, text, x, y, opts = {}) => {
    const {
        fontSizePt = 9,
        maxWidthMm = 80,
        color = '#0f172a',
        fontWeight = 'normal',
        lineHeightMultiplier = 1.55,
    } = opts;
    const str = String(text ?? '');
    if (!str) return 0;

    if (hasComplexUnicode(str)) {
        const img = renderUnicodeTextBlockToPng(str, {
            fontSizePt,
            maxWidthMm,
            color,
            fontWeight,
            lineHeightMultiplier,
        });
        doc.addImage(img.dataUrl, 'PNG', x, y - fontSizePt * 0.35, img.widthMm, img.heightMm);
        return img.heightMm;
    }

    doc.setFont('helvetica', fontWeight === 'bold' ? 'bold' : 'normal');
    doc.setFontSize(fontSizePt);
    doc.setTextColor(color);
    const wrapped = doc.splitTextToSize(str, maxWidthMm);
    doc.text(wrapped, x, y);
    return wrapped.length * (fontSizePt * 0.42);
};

function formatGramRange(minW, maxW) {
    if (minW === null || minW === undefined || minW === '') {
        if (maxW === null || maxW === undefined || maxW === '') return '-';
        return `${maxW} g`;
    }
    if (maxW === null || maxW === undefined || maxW === '' || Number(minW) === Number(maxW)) {
        return `${minW} g`;
    }
    return `${minW} - ${maxW} g`;
}

/**
 * Generates and downloads an A4 portrait PDF Order Slip for an Issued Supplier Purchase Order.
 */
export async function exportSupplierOrderSlipPdf({ spo, rows = [], viewMode = 'grouped' }) {
    await ensurePyidaungsuFontLoaded();

    const doc = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4',
    });

    const pageWidth = doc.internal.pageSize.getWidth(); // 210
    const pageHeight = doc.internal.pageSize.getHeight(); // 297
    const margin = 12;
    const contentWidth = pageWidth - margin * 2; // 186

    // Header Banner
    doc.setFillColor(15, 23, 42); // Slate-900
    doc.rect(margin, 12, contentWidth, 18, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(255, 255, 255);
    doc.text('SUPPLIER ORDER SLIP', margin + 5, 20.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(203, 213, 225);
    doc.text(
        viewMode === 'grouped'
            ? 'Consolidated Item & Ordered Quantity Sheet'
            : 'Detailed Branch Order & Quantity Sheet',
        margin + 5,
        26
    );

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(255, 255, 255);
    doc.text(String(spo?.spo_number || '-'), pageWidth - margin - 5, 20.5, { align: 'right' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(203, 213, 225);
    doc.text(`Printed: ${new Date().toLocaleDateString()}`, pageWidth - margin - 5, 26, { align: 'right' });

    // Metadata Info Box
    let currentY = 34;
    doc.setDrawColor(203, 213, 225);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(margin, currentY, contentWidth, 24, 2, 2, 'FD');

    const col1X = margin + 4;
    const col2X = margin + contentWidth / 2 + 4;
    const labelColor = '#64748b';
    const valueColor = '#0f172a';

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(labelColor);
    doc.text('SUPPLIER', col1X, currentY + 5.5);
    drawTextSmart(doc, spo?.supplier?.name || '-', col1X, currentY + 10.5, {
        fontSizePt: 9.5,
        maxWidthMm: contentWidth / 2 - 10,
        color: valueColor,
        fontWeight: 'bold',
    });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(labelColor);
    doc.text('PREPARED BY', col1X, currentY + 16.5);
    drawTextSmart(doc, spo?.created_by?.name || '-', col1X, currentY + 21, {
        fontSizePt: 8.5,
        maxWidthMm: contentWidth / 2 - 10,
        color: valueColor,
    });

    const orderedDateStr =
        spo?.ordered_date ||
        (spo?.ordered_at ? new Date(spo.ordered_at).toLocaleDateString() : '-');
    const etaStr = spo?.expected_arrival_date || '-';
    const totalQty = rows.reduce((sum, r) => sum + Number(r.ordered_qty || 0), 0);
    const totalGrams = rows.reduce((sum, r) => sum + Number(r.est_grams || 0), 0);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(labelColor);
    doc.text('ORDERED DATE / ETA', col2X, currentY + 5.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(valueColor);
    doc.text(`${orderedDateStr}   |   ETA: ${etaStr}`, col2X, currentY + 10.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(labelColor);
    doc.text('TOTAL ORDERED', col2X, currentY + 16.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor('#4338ca');
    doc.text(`${totalQty} pcs   (${Number(totalGrams.toFixed(3)).toLocaleString()} g)`, col2X, currentY + 21);

    currentY += 28;

    if (spo?.note) {
        const noteText = `Note: ${spo.note}`;
        let noteBoxHeight = 9;
        let noteImg = null;
        if (hasComplexUnicode(noteText)) {
            noteImg = renderUnicodeTextBlockToPng(noteText, {
                fontSizePt: 8.2,
                maxWidthMm: contentWidth - 8,
                color: '#334155',
            });
            noteBoxHeight = Math.max(9, noteImg.heightMm + 4);
        }
        doc.setFillColor(255, 251, 235);
        doc.setDrawColor(253, 230, 138);
        doc.roundedRect(margin, currentY, contentWidth, noteBoxHeight, 1.5, 1.5, 'FD');

        if (noteImg) {
            doc.addImage(noteImg.dataUrl, 'PNG', margin + 4, currentY + 2, noteImg.widthMm, noteImg.heightMm);
        } else {
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(8.2);
            doc.setTextColor('#334155');
            doc.text(doc.splitTextToSize(noteText, contentWidth - 8), margin + 4, currentY + 5.5);
        }
        currentY += noteBoxHeight + 4;
    }

    // Table columns: [#, Item / Product, Weight (g), Branch / Order, Ordered Qty, Check]
    // Total width = 186mm
    const colWidths = [10, 74, 28, 36, 20, 18];

    const bodyRows = rows.map((row, idx) => {
        const metaParts = [
            row.gold_type,
            row.item_name,
            row.length ? `Len: ${row.length}` : null,
            row.size_min || row.size_max ? `Size: ${row.size_min || '-'}-${row.size_max || '-'}` : null,
        ].filter(Boolean);

        const titleLine = [row.odoo_reference ? `[${row.odoo_reference}]` : null, row.product_name]
            .filter(Boolean)
            .join(' ');
        const detailLines = [titleLine];
        if (metaParts.length > 0) detailLines.push(metaParts.join(' · '));
        if (row.product_detail) detailLines.push(`Detail: ${row.product_detail}`);
        if (row.note) detailLines.push(`Note: ${row.note}`);

        const branchOrderText =
            viewMode === 'grouped'
                ? (row.orders || []).map((o) => `${o.branch_name} (${o.order_number}: ${o.ordered_qty})`).join('\n')
                : `${row.branch_name || '-'}\n${row.order_number || ''}`;

        return [
            String(idx + 1),
            detailLines.join('\n'),
            formatGramRange(row.weight_min, row.weight_max),
            branchOrderText || '-',
            String(row.ordered_qty ?? 0),
            '[   ]',
        ];
    });

    autoTable(doc, {
        startY: currentY,
        margin: { left: margin, right: margin },
        head: [['#', 'Item / Product', 'Weight (g)', 'Branch / Order', 'Order Qty', 'Check']],
        body: bodyRows,
        foot: [
            [
                '',
                `Total (${rows.length} ${viewMode === 'grouped' ? 'item(s)' : 'line(s)'})`,
                `${Number(totalGrams.toFixed(3)).toLocaleString()} g`,
                '',
                `${totalQty} pcs`,
                '',
            ],
        ],
        theme: 'grid',
        styles: {
            font: 'helvetica',
            fontSize: 8.2,
            cellPadding: 2.4,
            lineColor: [203, 213, 225],
            lineWidth: 0.2,
            textColor: [15, 23, 42],
            valign: 'middle',
        },
        headStyles: {
            fillColor: [30, 41, 59],
            textColor: [255, 255, 255],
            fontStyle: 'bold',
            fontSize: 8.2,
            halign: 'left',
        },
        footStyles: {
            fillColor: [241, 245, 249],
            textColor: [15, 23, 42],
            fontStyle: 'bold',
            fontSize: 8.5,
        },
        columnStyles: {
            0: { cellWidth: colWidths[0], halign: 'center' },
            1: { cellWidth: colWidths[1], halign: 'left' },
            2: { cellWidth: colWidths[2], halign: 'center' },
            3: { cellWidth: colWidths[3], halign: 'left' },
            4: { cellWidth: colWidths[4], halign: 'center', fontStyle: 'bold', fontSize: 9.5 },
            5: { cellWidth: colWidths[5], halign: 'center' },
        },
        didParseCell: (data) => {
            if (data.section !== 'body') return;
            const rawVal = data.cell.raw;
            if (!rawVal || typeof rawVal === 'object') return;
            const strVal = String(rawVal);
            if (hasComplexUnicode(strVal)) {
                const colW = colWidths[data.column.index] || 50;
                const innerW = Math.max(15, colW - 4.5);
                const isBoldCol = data.column.index === 1;
                const unicodeImg = renderUnicodeTextBlockToPng(strVal, {
                    fontSizePt: 8,
                    maxWidthMm: innerW,
                    color: isBoldCol ? '#0f172a' : '#334155',
                    fontWeight: 'normal',
                });
                data.cell._unicodeImg = unicodeImg;
                data.cell.text = new Array(Math.max(1, unicodeImg.lineCount)).fill(' ');
                data.cell.styles.minCellHeight = Math.max(6.8, unicodeImg.heightMm + 2.4);
            }
        },
        didDrawCell: (data) => {
            if (data.section === 'body' && data.cell._unicodeImg) {
                const img = data.cell._unicodeImg;
                const drawX = data.cell.x + 2.2;
                const drawY = data.cell.y + Math.max(1, (data.cell.height - img.heightMm) / 2);
                doc.addImage(img.dataUrl, 'PNG', drawX, drawY, img.widthMm, img.heightMm);
            }
        },
    });

    // Signature Block
    let sigY = (doc.lastAutoTable?.finalY || currentY + 40) + 14;
    if (sigY + 26 > pageHeight - 12) {
        doc.addPage();
        sigY = 24;
    }

    const sigCols = ['Prepared By', 'Supplier / Delivered By', 'Received & Checked By'];
    const sigWidth = contentWidth / 3;
    sigCols.forEach((label, idx) => {
        const startX = margin + idx * sigWidth + 4;
        const endX = margin + (idx + 1) * sigWidth - 6;

        doc.setDrawColor(148, 163, 184);
        doc.setLineWidth(0.3);
        doc.line(startX, sigY + 12, endX, sigY + 12);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.2);
        doc.setTextColor(30, 41, 59);
        doc.text(label, (startX + endX) / 2, sigY + 17, { align: 'center' });

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(100, 116, 139);
        doc.text('Date: ____ / ____ / 20____', (startX + endX) / 2, sigY + 22, { align: 'center' });
    });

    const safeSpo = String(spo?.spo_number || `SPO-${spo?.id || 'slip'}`).replace(/[^a-zA-Z0-9_-]+/g, '_');
    doc.save(`OrderSlip_${safeSpo}.pdf`);
}
