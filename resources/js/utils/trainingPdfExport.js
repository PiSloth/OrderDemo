import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { applyPyidaungsuFont } from './pdfFont';

/**
 * Generates and downloads a structured PDF report of all active users
 * grouped by Department -> then grouped by Office Position -> showing User Name & Applicable Training Catalogs.
 *
 * @param {Object} options
 * @param {Array} options.activeUsers List of active users with department, officePosition, and trainingAssignments
 * @param {Array} options.allTrainings List of active trainings with scopes and category
 * @param {Array} options.departments List of departments
 * @param {Array} options.officePositions List of office positions
 */
export async function exportTrainingMatrixPdf({
  activeUsers = [],
  allTrainings = [],
  departments = [],
  officePositions = []
}) {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const fontName = await applyPyidaungsuFont(doc);

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  let currentY = 16;

  // Header Colors
  const primaryColor = [14, 116, 144]; // Sky-700
  const secondaryColor = [71, 85, 105]; // Slate-600
  const lightBg = [240, 249, 255]; // Sky-50

  // 1. Report Title & Header
  try {
    doc.setFont(fontName, 'bold');
  } catch (e) {
    doc.setFont('helvetica', 'bold');
  }
  doc.setFontSize(16);
  doc.setTextColor(...primaryColor);
  doc.text('Employee Training & Compliance Matrix Report', margin, currentY);

  currentY += 6;
  try {
    doc.setFont(fontName, 'normal');
  } catch (e) {
    doc.setFont('helvetica', 'normal');
  }
  doc.setFontSize(9);
  doc.setTextColor(...secondaryColor);

  const nowStr = new Date().toLocaleString();
  doc.text(`Generated on: ${nowStr} • Training Master Management System`, margin, currentY);

  currentY += 8;

  // 2. Summary KPI Box
  const totalEmployees = activeUsers.length;
  const totalTrainingsCount = allTrainings.length;
  const totalDeptsCount = departments.length;

  doc.setFillColor(...lightBg);
  doc.setDrawColor(186, 230, 253);
  doc.roundedRect(margin, currentY, pageWidth - margin * 2, 14, 2, 2, 'FD');

  try {
    doc.setFont(fontName, 'bold');
  } catch (e) {
    doc.setFont('helvetica', 'bold');
  }
  doc.setFontSize(9);
  doc.setTextColor(3, 105, 161);

  const kpiText = `Active Workforce: ${totalEmployees} Employee(s)   |   Departments: ${totalDeptsCount}   |   Active Training Catalogs: ${totalTrainingsCount}`;
  doc.text(kpiText, margin + 4, currentY + 9);

  currentY += 20;

  // 3. Build Department -> Office Position -> Users Tree
  // Helper to find applicable trainings for a user's (department_id, office_position_id)
  const getApplicableTrainings = (user) => {
    const userDeptId = user.department_id;
    const userPosId = user.office_position_id;

    // Filter trainings matching this scope
    const scopedTrainings = allTrainings.filter((t) => {
      if (!t.scopes || t.scopes.length === 0) return false;
      return t.scopes.some((sc) => {
        const matchesDept = !sc.department_id || sc.department_id == userDeptId;
        const matchesPos = !sc.office_position_id || (userPosId && sc.office_position_id == userPosId);
        return matchesDept && matchesPos;
      });
    });

    // Also include any explicitly assigned trainings
    const assignments = user.training_assignments || user.trainingAssignments || [];
    const assignedIds = new Set(assignments.map((a) => a.training_id || a.training?.id));
    const assignedTrainings = allTrainings.filter((t) => assignedIds.has(t.id));

    // Combine unique
    const combined = [...scopedTrainings];
    assignedTrainings.forEach((t) => {
      if (!combined.some((item) => item.id === t.id)) {
        combined.push(t);
      }
    });

    return combined;
  };

  // Group Users by Department
  const deptGroups = {};
  activeUsers.forEach((user) => {
    const deptKey = user.department?.name || 'General / Unassigned Department';
    if (!deptGroups[deptKey]) {
      deptGroups[deptKey] = {};
    }

    const posKey = user.office_position?.name || user.officePosition?.name || 'General Staff / Unassigned Position';
    if (!deptGroups[deptKey][posKey]) {
      deptGroups[deptKey][posKey] = [];
    }

    deptGroups[deptKey][posKey].push(user);
  });

  // Table Body Rows Construction
  const tableRows = [];

  const deptNames = Object.keys(deptGroups).sort();
  if (deptNames.length === 0) {
    tableRows.push([
      {
        content: 'No active workforce employees found.',
        colSpan: 4,
        styles: { halign: 'center', fontSize: 9, textColor: [100, 116, 139] },
      },
    ]);
  } else {
    deptNames.forEach((deptName) => {
      const posGroups = deptGroups[deptName];
      let deptTotalEmployees = 0;
      Object.values(posGroups).forEach((uList) => (deptTotalEmployees += uList.length));

      // Department Header Row (Spans all columns)
      tableRows.push([
        {
          content: `DEPARTMENT: ${deptName.toUpperCase()} (${deptTotalEmployees} Employee${deptTotalEmployees > 1 ? 's' : ''})`,
          colSpan: 4,
          styles: {
            fillColor: [15, 23, 42], // Slate-900
            textColor: [255, 255, 255],
            fontStyle: 'bold',
            fontSize: 9.5,
            halign: 'left',
          },
        },
      ]);

      Object.keys(posGroups).sort().forEach((posName) => {
        const usersInPos = posGroups[posName];

        // Office Position Subheader Row
        tableRows.push([
          {
            content: `  Position: ${posName} (${usersInPos.length} Employee${usersInPos.length > 1 ? 's' : ''})`,
            colSpan: 4,
            styles: {
              fillColor: [224, 242, 254], // Sky-100
              textColor: [3, 105, 161], // Sky-700
              fontStyle: 'bold',
              fontSize: 8.5,
              halign: 'left',
            },
          },
        ]);

        // Employee Rows
        usersInPos.forEach((user, uIdx) => {
          const applicableTrainings = getApplicableTrainings(user);

          let trainingsText = '— No matching training scopes';
          if (applicableTrainings.length > 0) {
            trainingsText = applicableTrainings
              .map((t, idx) => `${idx + 1}. [${t.code}] ${t.title} (${t.passing_score}% pass • ${t.retrain_interval} ${t.retrain_unit})`)
              .join('\n');
          }

          tableRows.push([
            `${uIdx + 1}`,
            `${user.name}\n(${user.email})`,
            posName,
            trainingsText,
          ]);
        });
      });
    });
  }

  // 4. Render Table with AutoTable
  const autoTableConfig = {
    startY: currentY,
    head: [
      [
        '#',
        'Active Employee Name & Email',
        'Office Position',
        'Belonging / In-Scope Training Catalog(s)',
      ],
    ],
    body: tableRows,
    theme: 'grid',
    styles: {
      font: fontName,
      fontSize: 8,
      cellPadding: 3.5,
      valign: 'middle',
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [14, 116, 144], // Sky-700
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.5,
      halign: 'center',
    },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      1: { cellWidth: 50, fontStyle: 'bold' },
      2: { cellWidth: 35 },
      3: { cellWidth: 'auto', fontStyle: 'normal' },
    },
    margin: { left: margin, right: margin, bottom: 18 },
  };

  if (typeof autoTable === 'function') {
    autoTable(doc, autoTableConfig);
  } else if (typeof doc.autoTable === 'function') {
    doc.autoTable(autoTableConfig);
  }

  // Page Numbers Footer
  const totalPages = typeof doc.getNumberOfPages === 'function'
    ? doc.getNumberOfPages()
    : (doc.internal?.getNumberOfPages ? doc.internal.getNumberOfPages() : 1);

  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    try {
      doc.setFont(fontName, 'normal');
    } catch (e) {
      doc.setFont('helvetica', 'normal');
    }
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);

    const footerText = `Page ${i} of ${totalPages} • Training & Compliance Matrix`;
    doc.text(footerText, pageWidth / 2, pageHeight - 8, { align: 'center' });
  }

  // Save / Trigger Download
  const filename = `Training_Compliance_Matrix_Report_${new Date().toISOString().slice(0, 10)}.pdf`;
  doc.save(filename);
}

/**
 * Generates and downloads a Training Session Announcement PDF
 * with attendees grouped by Department, session schedule, venue, and daily attendance sign-in blocks.
 *
 * @param {Object} session
 */
/**
 * Generates an official Training Session Announcement PDF matching the warm-ivory
 * A4 edition template of Sessions/Form.jsx with accurate Myanmar Unicode shaping.
 *
 * @param {Object} session
 */
export async function exportSessionAnnouncementPdf(session) {
  if (!session) return;

  await ensurePyidaungsuFontLoaded();

  const todayDate = new Date().toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 210mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 297mm
  const margin = 18;
  const contentWidth = pageWidth - margin * 2; // 174mm
  const bottomLimit = pageHeight - 20;

  // Warm-Ivory Edition Template Palette (matches Sessions/Form.jsx)
  const IVORY_BG = [255, 253, 247]; // #FFFDF7
  const TINT_BG = [250, 247, 239]; // #FAF7EF
  const DEPT_BG = [245, 241, 230]; // #F5F1E6
  const INK = [15, 23, 42]; // #0F172A
  const BODY = [51, 65, 85]; // #334155
  const STONE_LABEL = [120, 113, 108]; // #78716C
  const STONE_MUTED = [168, 162, 158]; // #A8A29E
  const HAIRLINE = [234, 227, 210]; // #EAE3D2
  const ROW_LINE = [243, 239, 230]; // #F3EFE6
  const VIOLET = [124, 58, 237]; // #7C3AED
  const VIOLET_BG = [245, 243, 255]; // #F5F3FF
  const VIOLET_BORDER = [221, 214, 254]; // #DDD6FE
  const SKY = [3, 105, 161]; // #0369A1
  const SKY_BG = [240, 249, 255]; // #F0F9FF
  const SKY_BORDER = [186, 230, 253]; // #BAE6FD
  const EMERALD = [4, 120, 87]; // #047857
  const EMERALD_BG = [236, 253, 245]; // #ECFDF5
  const EMERALD_BORDER = [167, 243, 208]; // #A7F3D0

  const STATUS_STYLES = {
    PENDING: { fill: [255, 251, 235], border: [253, 230, 138], text: [146, 64, 14] },
    OPEN: { fill: [240, 249, 255], border: [186, 230, 253], text: [3, 105, 161] },
    IN_PROGRESS: { fill: [238, 242, 255], border: [199, 210, 254], text: [67, 56, 202] },
    COMPLETED: { fill: [236, 253, 245], border: [167, 243, 208], text: [4, 120, 87] },
    CANCELLED: { fill: [255, 241, 242], border: [254, 205, 211], text: [190, 18, 60] },
  };

  const sessionCode = cleanPlainText(session.session_code || 'N/A');
  const statusKey = String(session.status || 'PENDING').toUpperCase();
  const statusStyle = STATUS_STYLES[statusKey] || STATUS_STYLES.PENDING;
  const paintedPages = new Set([1]);

  const paintIvoryPage = () => {
    doc.setFillColor(...IVORY_BG);
    doc.rect(0, 0, pageWidth, pageHeight, 'F');
  };

  const drawHairline = (y, color = HAIRLINE, width = 0.25) => {
    doc.setDrawColor(...color);
    doc.setLineWidth(width);
    doc.line(margin, y, pageWidth - margin, y);
  };

  const drawContinuationHeader = () => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(...VIOLET);
    doc.text('HR MANAGEMENT  ·  TRAINING SESSION ANNOUNCEMENT (CONTINUED)', margin, 12);

    doc.setFont('courier', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...SKY);
    doc.text(sessionCode, pageWidth - margin, 12, { align: 'right' });

    drawHairline(15, HAIRLINE, 0.3);
    return 22;
  };

  const handleAutoTableWillDrawPage = (data) => {
    const pNum = data.pageNumber || 1;
    if (!paintedPages.has(pNum)) {
      paintIvoryPage();
      drawContinuationHeader();
      paintedPages.add(pNum);
    }
  };

  let currentY = margin + 4;
  paintIvoryPage();

  const ensureSpace = (neededH) => {
    if (currentY + neededH > bottomLimit) {
      doc.addPage();
      const total =
        typeof doc.getNumberOfPages === 'function'
          ? doc.getNumberOfPages()
          : doc.internal?.getNumberOfPages
          ? doc.internal.getNumberOfPages()
          : paintedPages.size + 1;
      paintIvoryPage();
      currentY = drawContinuationHeader();
      paintedPages.add(total);
    }
  };

  const drawSectionHeading = (stepNum, title, rightText = '') => {
    // Violet step circle badge (mirrors Form.jsx TOC / section cadence)
    doc.setFillColor(...VIOLET);
    doc.circle(margin + 2.7, currentY + 2.8, 2.7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(255, 255, 255);
    doc.text(String(stepNum), margin + 2.7, currentY + 3.85, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...INK);
    doc.text(title, margin + 7.5, currentY + 4.1);

    if (rightText) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(...STONE_LABEL);
      doc.text(rightText, pageWidth - margin, currentY + 4.1, { align: 'right' });
    }

    currentY += 8;
  };

  // Normalize key session metadata
  const sessionTitle = cleanPlainText(
    session.title || session.training?.title || 'Untitled Training Session'
  );
  const trainingCode = cleanPlainText(session.training?.code || '');
  const trainingTitle = cleanPlainText(session.training?.title || '');
  const catalogDisplay =
    trainingCode && trainingTitle
      ? `${trainingCode} — ${trainingTitle}`
      : trainingTitle || trainingCode || 'N/A';

  const placeLabel = cleanPlainText(
    session.place?.full_label || session.place?.name || ''
  );
  const venue = cleanPlainText(session.venue || '');
  const meetingLink = cleanPlainText(session.meeting_link || '');
  const isOnline =
    session.channel === 'online' ||
    (!session.channel && Boolean(meetingLink) && !placeLabel && !venue);
  const isGround =
    session.channel === 'ground' ||
    (!session.channel && !isOnline && Boolean(placeLabel || venue));

  const rawSlots = Array.isArray(session.schedule_slots) ? session.schedule_slots : [];
  const startDate = session.start_date
    ? String(session.start_date).substring(0, 10)
    : session.scheduled_at
    ? String(session.scheduled_at).substring(0, 10)
    : rawSlots[0]?.date || 'TBD';
  const endDate = session.end_date
    ? String(session.end_date).substring(0, 10)
    : rawSlots[rawSlots.length - 1]?.date || startDate;

  const normalizedSlots =
    rawSlots.length > 0
      ? rawSlots.map((sl, i) => ({
          day: `Day ${i + 1}`,
          date: sl.date ? String(sl.date).substring(0, 10) : 'TBD',
          time: sl.time || '—',
          trainer: cleanPlainText(sl.trainer_name || session.trainer?.name || 'TBA'),
          notes: cleanPlainText(sl.notes || `Day ${i + 1}`),
          status: String(sl.status || (statusKey === 'COMPLETED' ? 'COMPLETED' : 'PENDING')).toUpperCase(),
        }))
      : (
          Array.isArray(session.session_dates) && session.session_dates.length > 0
            ? session.session_dates
            : startDate !== 'TBD'
            ? [startDate]
            : []
        ).map((dStr, i) => ({
          day: `Day ${i + 1}`,
          date: String(dStr).substring(0, 10),
          time: session.scheduled_at ? String(session.scheduled_at).substring(11, 16) : '—',
          trainer: cleanPlainText(session.trainer?.name || 'TBA'),
          notes: `Day ${i + 1}`,
          status: statusKey === 'COMPLETED' ? 'COMPLETED' : 'PENDING',
        }));

  const durationDays =
    session.duration_days ||
    session.training?.duration_days ||
    Math.max(1, normalizedSlots.length);

  const slotTrainers = [
    ...new Set(
      rawSlots.map((sl) => cleanPlainText(sl.trainer_name || '')).filter(Boolean)
    ),
  ];
  const primaryTrainerName = cleanPlainText(
    session.trainer?.name ||
      (slotTrainers.length > 0 ? slotTrainers.join(', ') : 'To Be Assigned')
  );

  // ------------------------------------------------------------------
  // A. Sheet Header (Eyebrow + Optional Remedial + Status Pill + Heading)
  // ------------------------------------------------------------------
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(...VIOLET);
  doc.text('HR MANAGEMENT  ·  TRAINING SESSION ANNOUNCEMENT', margin, currentY);

  // Right-aligned status pill
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.6);
  const statusPillW = Math.max(16, doc.getTextWidth(statusKey) + 6);
  const pillH = 5;
  const pillY = currentY - 3.6;
  const statusPillX = pageWidth - margin - statusPillW;
  doc.setFillColor(...statusStyle.fill);
  doc.setDrawColor(...statusStyle.border);
  doc.setLineWidth(0.25);
  doc.roundedRect(statusPillX, pillY, statusPillW, pillH, 2.5, 2.5, 'FD');
  doc.setTextColor(...statusStyle.text);
  doc.text(statusKey, statusPillX + statusPillW / 2, pillY + 3.4, { align: 'center' });

  // Optional Remedial pill left of status pill
  const parentCode = cleanPlainText(
    session.parent_session?.session_code || session.parentSession?.session_code || ''
  );
  if (parentCode) {
    const remText = `REMEDIAL · ${parentCode}`;
    const remW = doc.getTextWidth(remText) + 6;
    const remX = statusPillX - remW - 2;
    doc.setFillColor(...VIOLET_BG);
    doc.setDrawColor(...VIOLET_BORDER);
    doc.roundedRect(remX, pillY, remW, pillH, 2.5, 2.5, 'FD');
    doc.setTextColor(...VIOLET);
    doc.text(remText, remX + remW / 2, pillY + 3.4, { align: 'center' });
  }

  currentY += 4.5;

  // Main Session Title Heading
  if (hasComplexUnicode(sessionTitle)) {
    const titleImg = renderUnicodeTextBlockToPng(sessionTitle, {
      fontSizePt: 18,
      maxWidthMm: contentWidth,
      color: '#0f172a',
      fontWeight: 'bold',
      lineHeightMultiplier: 1.4,
    });
    doc.addImage(
      titleImg.dataUrl,
      'PNG',
      margin,
      currentY,
      titleImg.widthMm,
      titleImg.heightMm
    );
    currentY += titleImg.heightMm + 5;
  } else {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.setTextColor(...INK);
    const titleLines = doc.splitTextToSize(sessionTitle, contentWidth);
    doc.text(titleLines, margin, currentY + 6);
    currentY += titleLines.length * 7.2 + 4.5;
  }

  drawHairline(currentY, HAIRLINE, 0.35);
  currentY += 6;

  // ------------------------------------------------------------------
  // B. 01 Session Info (Borderless Key-Value Rows + Sharp-Cap Location)
  // ------------------------------------------------------------------
  ensureSpace(46);
  drawSectionHeading('01', 'Session Info', `Issued ${todayDate}`);

  const labelWidth = 42;
  const valueX = margin + labelWidth + 2;
  const valueWidth = contentWidth - labelWidth - 2;

  const dateRangeDisplay =
    startDate === 'TBD'
      ? 'To Be Scheduled'
      : startDate !== endDate
      ? `${startDate} to ${endDate}  (${durationDays} day${durationDays > 1 ? 's' : ''})`
      : `${startDate}  (${durationDays} day${durationDays > 1 ? 's' : ''})`;

  const approverName = cleanPlainText(session.approver?.name || '');
  const workflowDisplay = session.approved_at
    ? `${statusKey}  ·  Approved${approverName ? ` by ${approverName}` : ''}`
    : `${statusKey}  ·  Awaiting Approval`;

  const locationValueText = isOnline
    ? meetingLink || 'Meeting link to be announced'
    : isGround
    ? [placeLabel, venue].filter(Boolean).join('  ·  ') || 'Venue to be announced'
    : 'To Be Announced';

  const infoRows = [
    { label: 'Session Code', value: sessionCode, style: 'code' },
    { label: 'Training Catalog', value: catalogDisplay, style: 'bold' },
    { label: 'Primary Trainer', value: primaryTrainerName, style: 'default' },
    { label: 'Location', value: locationValueText, style: 'location' },
    { label: 'Date & Duration', value: dateRangeDisplay, style: 'body' },
    {
      label: 'Workflow Status',
      value: workflowDisplay,
      style: session.approved_at ? 'emerald' : 'body',
    },
  ];

  infoRows.forEach((row, rIdx) => {
    if (row.style === 'location') {
      const capLabel = isOnline ? 'ONLINE' : isGround ? 'ON-GROUND' : 'TBD';
      const capFill = isOnline ? SKY_BG : isGround ? EMERALD_BG : TINT_BG;
      const capBorder = isOnline ? SKY_BORDER : isGround ? EMERALD_BORDER : HAIRLINE;
      const capText = isOnline ? SKY : isGround ? EMERALD : STONE_LABEL;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.8);
      const capW = Math.max(18, doc.getTextWidth(capLabel) + 6);
      const capH = 5.2;
      const textStartX = valueX + capW + 3;
      const availW = Math.max(25, pageWidth - margin - textStartX);

      let locImg = null;
      let locLines = [];
      let rowH = 8.4;

      if (hasComplexUnicode(row.value)) {
        locImg = renderUnicodeTextBlockToPng(row.value, {
          fontSizePt: 9,
          maxWidthMm: availW,
          color: '#0f172a',
          fontWeight: 'normal',
          lineHeightMultiplier: 1.5,
        });
        rowH = Math.max(8.4, locImg.heightMm + 2.6);
      } else {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(isOnline && meetingLink ? 8.2 : 9.2);
        locLines = doc.splitTextToSize(row.value, availW);
        rowH = Math.max(8.4, locLines.length * 4.2 + 3.6);
      }

      ensureSpace(rowH + 2);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      doc.setTextColor(...STONE_LABEL);
      doc.text(row.label, margin, currentY + 5.1);

      // Sharp-cap rectangle badge (no border radius to mirror sharp-cap design)
      const capY = currentY + (rowH - capH) / 2;
      doc.setFillColor(...capFill);
      doc.setDrawColor(...capBorder);
      doc.setLineWidth(0.3);
      doc.rect(valueX, capY, capW, capH, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.6);
      doc.setTextColor(...capText);
      doc.text(capLabel, valueX + capW / 2, capY + 3.5, { align: 'center' });

      if (locImg) {
        doc.addImage(
          locImg.dataUrl,
          'PNG',
          textStartX,
          currentY + Math.max(0.8, (rowH - locImg.heightMm) / 2),
          locImg.widthMm,
          locImg.heightMm
        );
      } else {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(isOnline && meetingLink ? 8.2 : 9.2);
        doc.setTextColor(...(isOnline && meetingLink ? SKY : INK));
        const textBlockH = locLines.length * 3.9;
        const firstBaseline = currentY + (rowH - textBlockH) / 2 + 3.1;
        doc.text(locLines, textStartX, firstBaseline);
      }

      currentY += rowH;
    } else {
      const isComplex = hasComplexUnicode(row.value);
      let rowH = 7.6;
      let valImg = null;
      let wrappedLines = null;

      if (isComplex) {
        valImg = renderUnicodeTextBlockToPng(row.value, {
          fontSizePt: 9.2,
          maxWidthMm: valueWidth,
          color:
            row.style === 'code'
              ? '#0369a1'
              : row.style === 'emerald'
              ? '#047857'
              : row.style === 'body'
              ? '#334155'
              : '#0f172a',
          fontWeight: row.style === 'code' || row.style === 'bold' ? 'bold' : 'normal',
          lineHeightMultiplier: 1.5,
        });
        rowH = Math.max(7.6, valImg.heightMm + 2.4);
      } else {
        doc.setFont(
          row.style === 'code' ? 'courier' : 'helvetica',
          row.style === 'code' || row.style === 'bold' || row.style === 'emerald'
            ? 'bold'
            : 'normal'
        );
        doc.setFontSize(row.style === 'code' ? 9.8 : 9.2);
        wrappedLines = doc.splitTextToSize(row.value, valueWidth);
        rowH = Math.max(7.6, wrappedLines.length * 4.3 + 3);
      }

      ensureSpace(rowH + 2);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      doc.setTextColor(...STONE_LABEL);
      doc.text(row.label, margin, currentY + 5);

      if (valImg) {
        doc.addImage(
          valImg.dataUrl,
          'PNG',
          valueX,
          currentY + Math.max(0.8, (rowH - valImg.heightMm) / 2),
          valImg.widthMm,
          valImg.heightMm
        );
      } else {
        if (row.style === 'code') {
          doc.setFont('courier', 'bold');
          doc.setFontSize(9.8);
          doc.setTextColor(...SKY);
        } else if (row.style === 'bold') {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(9.2);
          doc.setTextColor(...INK);
        } else if (row.style === 'emerald') {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(9);
          doc.setTextColor(...EMERALD);
        } else if (row.style === 'body') {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(9.2);
          doc.setTextColor(...BODY);
        } else {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(9.2);
          doc.setTextColor(...INK);
        }
        doc.text(wrappedLines, valueX, currentY + 5);
      }

      currentY += rowH;
    }

    if (rIdx < infoRows.length - 1) {
      drawHairline(currentY, ROW_LINE, 0.2);
    }
  });

  currentY += 1.5;
  drawHairline(currentY, HAIRLINE, 0.3);
  currentY += 6;

  // ------------------------------------------------------------------
  // C. 02 Schedule & Trainers (Clean Warm-Ivory AutoTable)
  // ------------------------------------------------------------------
  ensureSpace(24);
  drawSectionHeading(
    '02',
    'Schedule & Trainers',
    `${normalizedSlots.length} day${normalizedSlots.length === 1 ? '' : 's'}`
  );

  if (normalizedSlots.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9);
    doc.setTextColor(...STONE_MUTED);
    doc.text('No schedule slots configured yet.', margin, currentY + 3.5);
    currentY += 9;
  } else {
    const slotColWidths = [16, 26, 18, 42, 50, 22]; // sum = 174mm
    const slotTableConfig = {
      startY: currentY,
      head: [['Day', 'Date', 'Time', 'Trainer', 'Notes', 'Status']],
      body: normalizedSlots.map((sl) => [
        sl.day,
        sl.date,
        sl.time,
        sl.trainer,
        sl.notes,
        sl.status,
      ]),
      theme: 'plain',
      styles: {
        font: 'helvetica',
        fontSize: 8,
        textColor: BODY,
        fillColor: IVORY_BG,
        cellPadding: { top: 2.8, right: 2.2, bottom: 2.8, left: 2.2 },
        valign: 'middle',
        lineColor: HAIRLINE,
        lineWidth: { top: 0, right: 0, bottom: 0.2, left: 0 },
      },
      headStyles: {
        fillColor: TINT_BG,
        textColor: STONE_LABEL,
        fontStyle: 'bold',
        fontSize: 7.4,
        lineColor: HAIRLINE,
        lineWidth: { top: 0.3, right: 0, bottom: 0.3, left: 0 },
      },
      columnStyles: {
        0: { cellWidth: slotColWidths[0], fontStyle: 'bold', textColor: VIOLET },
        1: { cellWidth: slotColWidths[1], font: 'courier', fontSize: 7.6 },
        2: { cellWidth: slotColWidths[2], halign: 'center' },
        3: { cellWidth: slotColWidths[3], textColor: INK },
        4: { cellWidth: slotColWidths[4] },
        5: { cellWidth: slotColWidths[5], halign: 'center', fontStyle: 'bold', fontSize: 7 },
      },
      margin: { top: 22, left: margin, right: margin, bottom: 20 },
      willDrawPage: handleAutoTableWillDrawPage,
      didParseCell: (data) => {
        if (data.section !== 'body') return;
        const rawVal = data.cell.raw;
        if (data.column.index === 5) {
          data.cell.styles.textColor =
            String(rawVal).toUpperCase() === 'COMPLETED' ? EMERALD : [146, 64, 14];
        }
        if (rawVal === null || rawVal === undefined || typeof rawVal === 'object') return;
        const strVal = String(rawVal);
        if (hasComplexUnicode(strVal)) {
          const colW = slotColWidths[data.column.index] || 40;
          const innerW = Math.max(12, colW - 4.4);
          const unicodeImg = renderUnicodeTextBlockToPng(strVal, {
            fontSizePt: 8,
            maxWidthMm: innerW,
            color: data.column.index === 3 ? '#0f172a' : '#334155',
            fontWeight: data.column.index === 3 ? 'bold' : 'normal',
            lineHeightMultiplier: 1.5,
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
          const drawY = data.cell.y + Math.max(0.8, (data.cell.height - img.heightMm) / 2);
          doc.addImage(img.dataUrl, 'PNG', drawX, drawY, img.widthMm, img.heightMm);
        }
      },
    };

    if (typeof autoTable === 'function') {
      autoTable(doc, slotTableConfig);
    } else if (typeof doc.autoTable === 'function') {
      doc.autoTable(slotTableConfig);
    }

    currentY = (doc.lastAutoTable?.finalY || currentY + 12) + 7;
  }

  // ------------------------------------------------------------------
  // D. 03 Participants & Attendance (Grouped by Department)
  // ------------------------------------------------------------------
  const participants = Array.isArray(session.participants) ? session.participants : [];
  const attendedCount = participants.filter(
    (p) => String(p.attendance_status || '').toUpperCase() === 'ATTENDED'
  ).length;
  const attendedPct =
    participants.length > 0 ? Math.round((attendedCount / participants.length) * 100) : 0;

  ensureSpace(26);
  drawSectionHeading(
    '03',
    'Participants & Attendance',
    participants.length > 0
      ? `${participants.length} participant(s)  ·  Attended: ${attendedCount}/${participants.length} (${attendedPct}%)`
      : '0 participant(s)'
  );

  if (participants.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9);
    doc.setTextColor(...STONE_MUTED);
    doc.text('No participants assigned to this session yet.', margin, currentY + 3.5);
    currentY += 10;
  } else {
    const deptMap = {};
    participants.forEach((p) => {
      const deptName = cleanPlainText(
        p.user?.department?.name || 'General / Unassigned Department'
      );
      if (!deptMap[deptName]) {
        deptMap[deptName] = [];
      }
      deptMap[deptName].push(p);
    });

    const sessionDates =
      Array.isArray(session.session_dates) && session.session_dates.length > 0
        ? session.session_dates
        : normalizedSlots.length > 0
        ? normalizedSlots.map((sl) => sl.date)
        : startDate !== 'TBD'
        ? [startDate]
        : [];
    const displayDates = sessionDates.slice(0, 3);
    const totalCols = 3 + displayDates.length;

    // Column widths summing to 174mm
    const numW = 8;
    const overallW = 22;
    const dateColW =
      displayDates.length === 1
        ? 36
        : displayDates.length === 2
        ? 28
        : displayDates.length === 3
        ? 24
        : 0;
    const empW = contentWidth - numW - overallW - dateColW * displayDates.length;
    const attColWidths = [numW, empW, overallW, ...displayDates.map(() => dateColW)];

    const tableRows = [];
    Object.keys(deptMap)
      .sort()
      .forEach((deptName) => {
        const deptParticipants = deptMap[deptName];
        tableRows.push([
          {
            content: `${deptName}  (${deptParticipants.length})`,
            colSpan: totalCols,
            styles: {
              fillColor: DEPT_BG,
              textColor: VIOLET,
              fontStyle: 'bold',
              fontSize: 7.8,
              cellPadding: { top: 2.4, right: 2.5, bottom: 2.4, left: 2.5 },
              lineColor: HAIRLINE,
              lineWidth: { top: 0.25, right: 0, bottom: 0.25, left: 0 },
            },
          },
        ]);

        deptParticipants.forEach((p, idx) => {
          const name = cleanPlainText(p.user?.name || 'Unknown');
          const pos = cleanPlainText(
            p.user?.office_position?.name || p.user?.officePosition?.name || ''
          );
          const email = cleanPlainText(p.user?.email || '');
          const subLine = [pos, email].filter(Boolean).join('  ·  ');
          const employeeText = subLine ? `${name}\n${subLine}` : name;

          const overallRaw = String(p.attendance_status || 'REGISTERED').toUpperCase();
          const row = [String(idx + 1), employeeText, overallRaw];

          displayDates.forEach((dateKey) => {
            const dailyRecord = p.daily_attendance ? p.daily_attendance[dateKey] : null;
            if (!dailyRecord || !dailyRecord.status) {
              row.push('________');
            } else if (String(dailyRecord.status).toUpperCase() === 'ATTENDED') {
              row.push('Present');
            } else if (String(dailyRecord.status).toUpperCase() === 'ABSENT') {
              const reason = cleanPlainText(dailyRecord.notes || '');
              row.push(reason ? `Absent\n${reason}` : 'Absent');
            } else {
              row.push(cleanPlainText(dailyRecord.status));
            }
          });

          tableRows.push(row);
        });
      });

    const dynamicHeaders = ['#', 'Employee', 'Overall'];
    displayDates.forEach((dateKey, d) => {
      const slot = normalizedSlots[d];
      const lines = [`Day ${d + 1}`, String(dateKey).substring(0, 10)];
      if (slot?.time && slot.time !== '—') lines.push(slot.time);
      dynamicHeaders.push(lines.join('\n'));
    });

    const columnStyles = {
      0: { cellWidth: numW, halign: 'center', textColor: STONE_MUTED },
      1: { cellWidth: empW, textColor: INK },
      2: { cellWidth: overallW, halign: 'center', fontStyle: 'bold', fontSize: 7 },
    };
    displayDates.forEach((_, idx) => {
      columnStyles[3 + idx] = {
        cellWidth: dateColW,
        halign: 'center',
        fontSize: 7.4,
      };
    });

    const attTableConfig = {
      startY: currentY,
      head: [dynamicHeaders],
      body: tableRows,
      theme: 'plain',
      styles: {
        font: 'helvetica',
        fontSize: 7.8,
        textColor: BODY,
        fillColor: IVORY_BG,
        cellPadding: { top: 2.6, right: 2, bottom: 2.6, left: 2 },
        valign: 'middle',
        lineColor: ROW_LINE,
        lineWidth: { top: 0, right: 0, bottom: 0.2, left: 0 },
      },
      headStyles: {
        fillColor: TINT_BG,
        textColor: STONE_LABEL,
        fontStyle: 'bold',
        fontSize: 7.2,
        halign: 'center',
        lineColor: HAIRLINE,
        lineWidth: { top: 0.3, right: 0, bottom: 0.3, left: 0 },
      },
      columnStyles,
      margin: { top: 22, left: margin, right: margin, bottom: 20 },
      willDrawPage: handleAutoTableWillDrawPage,
      didParseCell: (data) => {
        if (data.section !== 'body') return;
        const rawVal = data.cell.raw;

        // Department banner rows (object cell with colSpan)
        if (rawVal && typeof rawVal === 'object' && rawVal.colSpan) {
          const bannerText = String(rawVal.content || '');
          if (hasComplexUnicode(bannerText)) {
            const unicodeImg = renderUnicodeTextBlockToPng(bannerText, {
              fontSizePt: 8,
              maxWidthMm: contentWidth - 5,
              color: '#7c3aed',
              fontWeight: 'bold',
              lineHeightMultiplier: 1.4,
            });
            data.cell._unicodeImg = unicodeImg;
            data.cell._unicodeOffsetX = 2.5;
            data.cell.text = new Array(Math.max(1, unicodeImg.lineCount)).fill(' ');
            data.cell.styles.minCellHeight = Math.max(6.8, unicodeImg.heightMm + 2.2);
          }
          return;
        }

        if (rawVal === null || rawVal === undefined) return;
        const strVal = String(rawVal);

        // Status color tinting for Overall & Day columns
        if (data.column.index === 2) {
          const upper = strVal.toUpperCase();
          data.cell.styles.textColor =
            upper === 'ATTENDED'
              ? EMERALD
              : upper === 'ABSENT'
              ? [190, 18, 60]
              : STONE_LABEL;
        } else if (data.column.index >= 3) {
          if (strVal.startsWith('Present')) {
            data.cell.styles.textColor = EMERALD;
            data.cell.styles.fontStyle = 'bold';
          } else if (strVal.startsWith('Absent')) {
            data.cell.styles.textColor = [190, 18, 60];
          } else {
            data.cell.styles.textColor = STONE_MUTED;
          }
        }

        if (hasComplexUnicode(strVal)) {
          const colW = attColWidths[data.column.index] || 40;
          const innerW = Math.max(12, colW - 4.4);
          const isAbsentCell = data.column.index >= 3 && strVal.startsWith('Absent');
          const unicodeImg = renderUnicodeTextBlockToPng(strVal, {
            fontSizePt: data.column.index === 1 ? 7.8 : 7.3,
            maxWidthMm: innerW,
            color: isAbsentCell
              ? '#be123c'
              : data.column.index === 1
              ? '#0f172a'
              : '#334155',
            fontWeight: data.column.index === 1 ? 'normal' : 'normal',
            lineHeightMultiplier: 1.5,
          });
          data.cell._unicodeImg = unicodeImg;
          data.cell._unicodeOffsetX = 2.2;
          data.cell.text = new Array(Math.max(1, unicodeImg.lineCount)).fill(' ');
          data.cell.styles.minCellHeight = Math.max(6.8, unicodeImg.heightMm + 2.4);
        }
      },
      didDrawCell: (data) => {
        if (data.section === 'body' && data.cell._unicodeImg) {
          const img = data.cell._unicodeImg;
          const drawX = data.cell.x + (data.cell._unicodeOffsetX || 2.2);
          const drawY = data.cell.y + Math.max(0.8, (data.cell.height - img.heightMm) / 2);
          doc.addImage(img.dataUrl, 'PNG', drawX, drawY, img.widthMm, img.heightMm);
        }
      },
    };

    if (typeof autoTable === 'function') {
      autoTable(doc, attTableConfig);
    } else if (typeof doc.autoTable === 'function') {
      doc.autoTable(attTableConfig);
    }

    currentY = (doc.lastAutoTable?.finalY || currentY + 18) + 6;
  }

  // ------------------------------------------------------------------
  // E. Compliance Notice & Minimalist Editorial Sign-Off Block
  // ------------------------------------------------------------------
  ensureSpace(36);
  currentY += 4;
  drawHairline(currentY, HAIRLINE, 0.3);
  currentY += 5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(...STONE_LABEL);
  doc.text('GUIDELINES & COMPLIANCE NOTICE', margin, currentY);
  currentY += 4.2;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(...BODY);
  doc.text(
    '1. Full session attendance is mandatory. Any absence must include a recorded reason with supervisor approval.',
    margin,
    currentY
  );
  currentY += 4;
  doc.text(
    '2. After training completion and HR/trainer approval, the online assessment will unlock in the Employee Portal.',
    margin,
    currentY
  );
  currentY += 9;

  const sigColW = contentWidth / 2 - 8;
  const rightColX = margin + contentWidth / 2 + 8;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(...STONE_LABEL);
  doc.text('Trainer / Facilitator', margin, currentY);
  doc.text('Training Approver / HR Manager', rightColX, currentY);
  currentY += 9;

  doc.setDrawColor(...HAIRLINE);
  doc.setLineWidth(0.3);
  doc.line(margin, currentY, margin + sigColW, currentY);
  doc.line(rightColX, currentY, rightColX + sigColW, currentY);
  currentY += 3.8;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(...STONE_MUTED);
  doc.text(`Signature & Name  ·  Date: ${todayDate}`, margin, currentY);
  doc.text('Signature & Name  ·  Date: ____________', rightColX, currentY);

  // ------------------------------------------------------------------
  // F. Running Page Number Footers on All Pages
  // ------------------------------------------------------------------
  const totalPages =
    typeof doc.getNumberOfPages === 'function'
      ? doc.getNumberOfPages()
      : doc.internal?.getNumberOfPages
      ? doc.internal.getNumberOfPages()
      : 1;

  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    drawHairline(pageHeight - 13, HAIRLINE, 0.25);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...STONE_MUTED);
    doc.text(
      `Training Session Announcement  ·  ${sessionCode}  ·  Generated ${todayDate}`,
      margin,
      pageHeight - 8
    );
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 8, {
      align: 'right',
    });
  }

  const safeCode = (session.session_code || 'Session').replace(/[^A-Za-z0-9_-]/g, '_');
  const filename = `Training_Announcement_${safeCode}_${new Date().toISOString().slice(0, 10)}.pdf`;
  doc.save(filename);
  return { doc, filename };
}

/**
 * Ensures the Pyidaungsu webfont is loaded in the browser's FontFaceSet
 * before drawing Myanmar script onto an offscreen 2D canvas.
 */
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

/**
 * Strips HTML tags and normalizes whitespace.
 */
const cleanPlainText = (text, preserveNewlines = false) => {
  if (!text) return '';
  let s = typeof text !== 'string' ? String(text) : text;
  if (/<[a-z][\s\S]*>/i.test(s)) {
    const div = document.createElement('div');
    div.innerHTML = s;
    s = (div.textContent || div.innerText || '').trim();
  }
  s = s.replace(/\r\n/g, '\n');
  if (preserveNewlines) {
    return s
      .split('\n')
      .map((line) => line.replace(/[ \t]+/g, ' ').trim())
      .filter((line, idx, arr) => line.length > 0 || (idx > 0 && idx < arr.length - 1))
      .join('\n')
      .trim();
  }
  return s.replace(/\s+/g, ' ').trim();
};

/**
 * Detects whether a string contains Myanmar Unicode characters or non-ASCII glyphs
 * that require the browser's native HarfBuzz OpenType text shaper.
 */
const hasComplexUnicode = (text) => /[^\x00-\x7F]/.test(String(text || ''));

/**
 * Splits a single paragraph into wrappable tokens (words & Myanmar syllable clusters)
 * so 2D canvas measureText wraps cleanly without overflowing.
 */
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
  // Regex fallback: split on whitespace and Myanmar base consonant syllable boundaries
  return paragraph
    .split(/( +|(?=[\u1000-\u1021\u1023-\u102A\u103F\u1040-\u104F])(?<![\u1031\u1039\u103A]))/g)
    .filter(Boolean);
};

/**
 * Renders Unicode / Myanmar text onto an offscreen 2D <canvas> using native
 * CanvasRenderingContext2D.fillText() at 4x DPI (384 DPI).
 *
 * Why native 2D canvas instead of html2canvas or raw jsPDF text:
 * 1. Unlike raw jsPDF, the browser's 2D canvas uses HarfBuzz OpenType shaping so
 *    Myanmar vowels (ေ), medials (ြ, ွ), and stacked consonants render in 100% accurate visual order.
 * 2. Unlike html2canvas (which breaks under `html { zoom: 0.75 }` and collides words),
 *    offscreen 2D canvas `ctx.fillText(line, x, y)` draws each full line in a single native pass
 *    in unzoomed canvas coordinate space with zero word collisions.
 */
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

    // First try space-delimited tokens so English phrases and spaced Myanmar phrases stay grouped;
    // break long tokens further using Myanmar syllable segmentation when needed.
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

  if (wrappedLines.length === 0) {
    wrappedLines.push('');
  }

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

/**
 * Generates and downloads the Training Catalog PDF matching the A4 borderless
 * Edition Template (Form.jsx): warm ivory sheet, violet eyebrow + status pill,
 * large Catalog Name heading, hairline-divided Info List, Description paragraph,
 * Connected Documents paragraph separated by " / ", and Target Audience Scopes list.
 * Uses vector jsPDF for crisp layout/ASCII and native 4x DPI 2D Canvas HarfBuzz
 * shaping for Myanmar Unicode text.
 *
 * @param {Object} options
 * @param {Array} [options.trainings=[]] List of training catalog objects
 * @param {Object|null} [options.singleTraining=null] If set, exports only this specific training
 */
export async function exportTrainingCurriculumPdf({
  trainings = [],
  singleTraining = null,
}) {
  await ensurePyidaungsuFontLoaded();

  const trainingsList = singleTraining
    ? [singleTraining]
    : (trainings && trainings.length > 0 ? trainings : []);

  const todayDate = new Date().toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 210mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 297mm
  const margin = 18;
  const contentWidth = pageWidth - margin * 2; // 174mm
  const bottomLimit = pageHeight - 20;

  // Edition Template Palette (aligned with Form.jsx)
  const IVORY_BG = [255, 253, 247]; // #FFFDF7
  const INK = [15, 23, 42]; // #0F172A
  const BODY = [51, 65, 85]; // #334155
  const STONE_LABEL = [120, 113, 108]; // #78716C
  const STONE_MUTED = [168, 162, 158]; // #A8A29E
  const HAIRLINE = [234, 227, 210]; // #EAE3D2
  const ROW_LINE = [243, 239, 230]; // #F3EFE6
  const VIOLET = [124, 58, 237]; // #7C3AED
  const SKY_CODE = [3, 105, 161]; // #0369A1
  const EMERALD = [4, 120, 87]; // #047857

  const STATUS_STYLES = {
    active: { fill: [236, 253, 245], border: [167, 243, 208], text: [4, 120, 87] },
    draft: { fill: [255, 251, 235], border: [253, 230, 138], text: [180, 83, 9] },
    archived: { fill: [245, 245, 244], border: [214, 211, 209], text: [87, 83, 78] },
  };

  const paintIvoryPage = () => {
    doc.setFillColor(...IVORY_BG);
    doc.rect(0, 0, pageWidth, pageHeight, 'F');
  };

  const drawContinuationHeader = (contCode) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(...VIOLET);
    doc.text('TRAINING MASTER  ·  CATALOG SHEET (CONTINUED)', margin, 12);

    if (contCode) {
      doc.setFont('courier', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(...SKY_CODE);
      doc.text(contCode, pageWidth - margin, 12, { align: 'right' });
    }

    doc.setDrawColor(...HAIRLINE);
    doc.setLineWidth(0.3);
    doc.line(margin, 15, pageWidth - margin, 15);
    return 22;
  };

  let currentY = margin + 4;
  paintIvoryPage();

  const ensureSpace = (neededH, contCode) => {
    if (currentY + neededH > bottomLimit) {
      doc.addPage();
      paintIvoryPage();
      currentY = drawContinuationHeader(contCode);
    }
  };

  const drawHairline = (y, color = HAIRLINE, width = 0.25) => {
    doc.setDrawColor(...color);
    doc.setLineWidth(width);
    doc.line(margin, y, pageWidth - margin, y);
  };

  const drawSectionHeading = (title, rightText = '') => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...INK);
    doc.text(title, margin, currentY + 4.2);

    if (rightText) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(...STONE_LABEL);
      doc.text(rightText, pageWidth - margin, currentY + 4.2, { align: 'right' });
    }

    currentY += 7.5;
  };

  // Empty state
  if (trainingsList.length === 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...VIOLET);
    doc.text('TRAINING MASTER  ·  CATALOG SHEET', margin, currentY);
    currentY += 12;

    doc.setFont('helvetica', 'italic');
    doc.setFontSize(10);
    doc.setTextColor(...STONE_MUTED);
    doc.text('No training catalogs available for export.', margin, currentY);
    currentY += 10;
  }

  // Render each catalog as its own clean A4 edition sheet
  for (let i = 0; i < trainingsList.length; i++) {
    if (i > 0) {
      doc.addPage();
      paintIvoryPage();
      currentY = margin + 4;
    }

    const t = trainingsList[i];
    const code = cleanPlainText(t.code || 'N/A');
    const title = cleanPlainText(t.title || 'Untitled Training Catalog');
    const statusKey = String(t.status || 'active').toLowerCase();
    const statusLabel = statusKey.charAt(0).toUpperCase() + statusKey.slice(1);
    const statusStyle = STATUS_STYLES[statusKey] || STATUS_STYLES.archived;
    const categoryName = cleanPlainText(t.category?.name || 'General');
    const passScore = `${t.passing_score ?? 80}%`;
    const retrainText = `Every ${t.retrain_interval ?? 12} ${cleanPlainText(t.retrain_unit || 'month')}(s)`;
    const durationText = `${t.duration_days || 1} day(s)`;
    const description = cleanPlainText(t.description, true);
    const docs = t.company_documents || t.companyDocuments || [];
    const scopes = t.scopes || [];

    // ----------------------------------------------------------------
    // A. Sheet Header (Eyebrow + Status Pill + Large Catalog Name Heading)
    // ----------------------------------------------------------------
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...VIOLET);
    doc.text('TRAINING MASTER  ·  CATALOG SHEET', margin, currentY);

    // Status pill (right aligned)
    const pillText = statusKey.toUpperCase();
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    const pillTextW = doc.getTextWidth(pillText);
    const pillW = Math.max(16, pillTextW + 6);
    const pillH = 5;
    const pillX = pageWidth - margin - pillW;
    const pillY = currentY - 3.6;
    doc.setFillColor(...statusStyle.fill);
    doc.setDrawColor(...statusStyle.border);
    doc.setLineWidth(0.25);
    doc.roundedRect(pillX, pillY, pillW, pillH, 2.5, 2.5, 'FD');
    doc.setTextColor(...statusStyle.text);
    doc.text(pillText, pillX + pillW / 2, pillY + 3.4, { align: 'center' });

    currentY += 4.5;

    // Heading = Catalog Name
    if (hasComplexUnicode(title)) {
      const titleImg = renderUnicodeTextBlockToPng(title, {
        fontSizePt: 18,
        maxWidthMm: contentWidth,
        color: '#0f172a',
        fontWeight: 'bold',
        lineHeightMultiplier: 1.4,
      });
      doc.addImage(
        titleImg.dataUrl,
        'PNG',
        margin,
        currentY,
        titleImg.widthMm,
        titleImg.heightMm
      );
      currentY += titleImg.heightMm + 5;
    } else {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(18);
      doc.setTextColor(...INK);
      const titleLines = doc.splitTextToSize(title, contentWidth);
      const lineStep = 7.2;
      doc.text(titleLines, margin, currentY + 6);
      currentY += titleLines.length * lineStep + 4.5;
    }

    drawHairline(currentY, HAIRLINE, 0.35);
    currentY += 3;

    // ----------------------------------------------------------------
    // B. Info List (Borderless key-value rows under Heading)
    // ----------------------------------------------------------------
    const labelWidth = 44;
    const valueX = margin + labelWidth + 2;
    const valueWidth = contentWidth - labelWidth - 2;

    const infoRows = [
      { label: 'Training Code', value: code, style: 'code' },
      { label: 'Category', value: categoryName, style: 'default' },
      { label: 'Status', value: statusLabel, style: 'default' },
      { label: 'Passing Score', value: passScore, style: 'score' },
      { label: 'Retrain Interval', value: retrainText, style: 'body' },
      { label: 'Session Duration', value: durationText, style: 'body' },
    ];

    infoRows.forEach((row, rIdx) => {
      const isComplex = hasComplexUnicode(row.value);
      let rowH = 7.5;
      let valImg = null;

      if (isComplex) {
        valImg = renderUnicodeTextBlockToPng(row.value, {
          fontSizePt: 9.5,
          maxWidthMm: valueWidth,
          color:
            row.style === 'code'
              ? '#0369a1'
              : row.style === 'score'
              ? '#047857'
              : row.style === 'body'
              ? '#334155'
              : '#0f172a',
          fontWeight: row.style === 'code' || row.style === 'score' ? 'bold' : 'normal',
          lineHeightMultiplier: 1.5,
        });
        rowH = Math.max(7.5, valImg.heightMm + 2.4);
      }

      ensureSpace(rowH + 2, code);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      doc.setTextColor(...STONE_LABEL);
      doc.text(row.label, margin, currentY + 4.9);

      if (valImg) {
        doc.addImage(
          valImg.dataUrl,
          'PNG',
          valueX,
          currentY + Math.max(0.8, (rowH - valImg.heightMm) / 2),
          valImg.widthMm,
          valImg.heightMm
        );
      } else {
        if (row.style === 'code') {
          doc.setFont('courier', 'bold');
          doc.setFontSize(10);
          doc.setTextColor(...SKY_CODE);
        } else if (row.style === 'score') {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(9.5);
          doc.setTextColor(...EMERALD);
        } else if (row.style === 'body') {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(9.5);
          doc.setTextColor(...BODY);
        } else {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(9.5);
          doc.setTextColor(...INK);
        }
        doc.text(row.value, valueX, currentY + 5);
      }

      currentY += rowH;
      if (rIdx < infoRows.length - 1) {
        drawHairline(currentY, ROW_LINE, 0.2);
      }
    });

    currentY += 1.5;
    drawHairline(currentY, HAIRLINE, 0.3);
    currentY += 6;

    // ----------------------------------------------------------------
    // C. Description Section
    // ----------------------------------------------------------------
    if (!description) {
      ensureSpace(16, code);
      drawSectionHeading('Description');
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(9.2);
      doc.setTextColor(...STONE_MUTED);
      doc.text('No description provided.', margin, currentY + 3.5);
      currentY += 8;
    } else if (hasComplexUnicode(description)) {
      const descImg = renderUnicodeTextBlockToPng(description, {
        fontSizePt: 9.5,
        maxWidthMm: contentWidth,
        color: '#334155',
        fontWeight: 'normal',
        lineHeightMultiplier: 1.65,
      });
      ensureSpace(10 + descImg.heightMm, code);
      drawSectionHeading('Description');
      doc.addImage(
        descImg.dataUrl,
        'PNG',
        margin,
        currentY,
        descImg.widthMm,
        descImg.heightMm
      );
      currentY += descImg.heightMm + 3;
    } else {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      const descLines = doc.splitTextToSize(description, contentWidth);
      const descH = descLines.length * 4.8;
      ensureSpace(10 + descH, code);
      drawSectionHeading('Description');
      doc.setTextColor(...BODY);
      doc.text(descLines, margin, currentY + 3.5, { lineHeightFactor: 1.43 });
      currentY += descH + 3;
    }

    currentY += 2;
    drawHairline(currentY, HAIRLINE, 0.25);
    currentY += 6;

    // ----------------------------------------------------------------
    // D. Connected Documents Section (inline paragraph separated by " / ")
    // ----------------------------------------------------------------
    const docsCountLabel = `${docs.length} linked`;

    if (docs.length === 0) {
      ensureSpace(16, code);
      drawSectionHeading('Connected Documents', docsCountLabel);
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(9.2);
      doc.setTextColor(...STONE_MUTED);
      doc.text('No documents linked yet.', margin, currentY + 3.5);
      currentY += 8;
    } else {
      const docsParagraph = docs
        .map((d) => cleanPlainText(d.title || 'Untitled Document'))
        .join('  /  ');

      if (hasComplexUnicode(docsParagraph)) {
        const docsImg = renderUnicodeTextBlockToPng(docsParagraph, {
          fontSizePt: 9.5,
          maxWidthMm: contentWidth,
          color: '#334155',
          fontWeight: 'normal',
          lineHeightMultiplier: 1.7,
        });
        ensureSpace(10 + docsImg.heightMm, code);
        drawSectionHeading('Connected Documents', docsCountLabel);
        doc.addImage(
          docsImg.dataUrl,
          'PNG',
          margin,
          currentY,
          docsImg.widthMm,
          docsImg.heightMm
        );
        currentY += docsImg.heightMm + 3;
      } else {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.5);
        const docLines = doc.splitTextToSize(docsParagraph, contentWidth);
        const docsH = docLines.length * 5;
        ensureSpace(10 + docsH, code);
        drawSectionHeading('Connected Documents', docsCountLabel);
        doc.setTextColor(...BODY);
        doc.text(docLines, margin, currentY + 3.5, { lineHeightFactor: 1.48 });
        currentY += docsH + 3;
      }
    }

    currentY += 2;
    drawHairline(currentY, HAIRLINE, 0.25);
    currentY += 6;

    // ----------------------------------------------------------------
    // E. Target Audience Scopes Section (borderless hairline rows)
    // ----------------------------------------------------------------
    const scopesCountLabel = `${scopes.length} ${scopes.length === 1 ? 'rule' : 'rules'}`;
    ensureSpace(16, code);
    drawSectionHeading('Target Audience Scopes', scopesCountLabel);

    if (scopes.length === 0) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(9.2);
      doc.setTextColor(...STONE_MUTED);
      doc.text('No target scopes defined yet.', margin, currentY + 3.5);
      currentY += 8;
    } else {
      scopes.forEach((s, sIdx) => {
        const deptName = cleanPlainText(s.department?.name || 'Any Department');
        const posName = cleanPlainText(
          s.office_position?.name ||
            s.officePosition?.name ||
            'All Positions (Entire Department)'
        );
        const combinedComplex = hasComplexUnicode(deptName) || hasComplexUnicode(posName);

        if (combinedComplex) {
          const scopeLine = `${deptName}   →   ${posName}`;
          const scopeImg = renderUnicodeTextBlockToPng(scopeLine, {
            fontSizePt: 9.5,
            maxWidthMm: contentWidth,
            color: '#1e293b',
            fontWeight: 'normal',
            lineHeightMultiplier: 1.5,
          });
          const rowH = Math.max(7.5, scopeImg.heightMm + 2.4);
          ensureSpace(rowH + 1, code);
          doc.addImage(
            scopeImg.dataUrl,
            'PNG',
            margin,
            currentY + Math.max(0.8, (rowH - scopeImg.heightMm) / 2),
            scopeImg.widthMm,
            scopeImg.heightMm
          );
          currentY += rowH;
        } else {
          const rowH = 7.5;
          ensureSpace(rowH + 1, code);

          const halfW = contentWidth * 0.44;
          const arrowX = margin + halfW + 4;
          const posX = arrowX + 10;

          doc.setFont('helvetica', 'normal');
          doc.setFontSize(9.5);
          doc.setTextColor(...INK);
          doc.text(doc.splitTextToSize(deptName, halfW)[0] || deptName, margin, currentY + 4.9);

          // Subtle vector arrow
          const arrowMidY = currentY + 3.8;
          doc.setDrawColor(...STONE_MUTED);
          doc.setLineWidth(0.28);
          doc.line(arrowX, arrowMidY, arrowX + 4.2, arrowMidY);
          doc.line(arrowX + 3.0, arrowMidY - 1.1, arrowX + 4.2, arrowMidY);
          doc.line(arrowX + 3.0, arrowMidY + 1.1, arrowX + 4.2, arrowMidY);

          doc.setTextColor(...BODY);
          doc.text(
            doc.splitTextToSize(posName, pageWidth - margin - posX)[0] || posName,
            posX,
            currentY + 4.9
          );

          currentY += rowH;
        }

        if (sIdx < scopes.length - 1) {
          drawHairline(currentY, ROW_LINE, 0.2);
        }
      });
    }
  }

  // ------------------------------------------------------------------
  // Minimalist Editorial Sign-Off Block (Last Page)
  // ------------------------------------------------------------------
  const sigBlockH = 26;
  const lastCode =
    trainingsList.length > 0
      ? cleanPlainText(trainingsList[trainingsList.length - 1].code || '')
      : '';

  if (currentY + sigBlockH > pageHeight - 20) {
    doc.addPage();
    paintIvoryPage();
    currentY = drawContinuationHeader(lastCode) + 4;
  } else {
    currentY += 12;
  }

  drawHairline(currentY, HAIRLINE, 0.3);
  currentY += 5.5;

  const sigColW = contentWidth / 2 - 8;
  const rightColX = margin + contentWidth / 2 + 8;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(...STONE_LABEL);
  doc.text('Prepared By', margin, currentY);
  doc.text('Approved By', rightColX, currentY);
  currentY += 8;

  doc.setDrawColor(...HAIRLINE);
  doc.setLineWidth(0.3);
  doc.line(margin, currentY, margin + sigColW, currentY);
  doc.line(rightColX, currentY, rightColX + sigColW, currentY);
  currentY += 3.8;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(...STONE_MUTED);
  doc.text(`Signature & Name  ·  Date: ${todayDate}`, margin, currentY);
  doc.text('Signature & Name  ·  Date: ____________', rightColX, currentY);

  // ------------------------------------------------------------------
  // Running Page Number Footers on All Pages
  // ------------------------------------------------------------------
  const totalPages =
    typeof doc.getNumberOfPages === 'function'
      ? doc.getNumberOfPages()
      : doc.internal?.getNumberOfPages
      ? doc.internal.getNumberOfPages()
      : 1;

  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    drawHairline(pageHeight - 13, HAIRLINE, 0.25);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...STONE_MUTED);
    doc.text(`Training Master Catalog  ·  Generated ${todayDate}`, margin, pageHeight - 8);
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 8, {
      align: 'right',
    });
  }

  const filename = singleTraining
    ? `Training_Catalog_${singleTraining.code || 'Course'}_Documents_${new Date().toISOString().slice(0, 10)}.pdf`
    : `Training_Catalog_Documents_Report_${new Date().toISOString().slice(0, 10)}.pdf`;

  doc.save(filename);
  return { doc, filename };
}


