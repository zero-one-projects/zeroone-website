const path = require('node:path');
const PDFDocument = require('pdfkit');

function renderSalesDocumentPdf({
  reference, title, pdfTitle, email, dates, recipient, recipientHeading, recipientAside, currency,
  arranged = false, issuer, issuerLabel, footer
}, draw) {
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({
      size: 'A4', margin: 42, bufferPages: Boolean(footer), info: { Title: pdfTitle, Author: 'Zero One Information Technology Inc.' }
    });
    const chunks = [];
    pdf.on('data', chunk => chunks.push(chunk));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);

    try {
      pdf.registerFont('Body', path.resolve(__dirname, '../assets/fonts/Lato-Regular.ttf'));
      pdf.registerFont('Bold', path.resolve(__dirname, '../assets/fonts/Lato-Bold.ttf'));
      const numbers = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const money = value => (currency || 'PHP') + ' ' + numbers.format(Number(value) || 0);
      const text = (value, options = {}) => {
        if (value) pdf.font(options.bold ? 'Bold' : 'Body').fillColor(options.color || '#172033')
          .fontSize(options.size || 11).text(value, {
            lineGap: 3, align: options.align, width: options.width, continued: options.continued
          });
      };
      const heading = label => {
        if (pdf.y > pdf.page.height - 95) pdf.addPage();
        pdf.moveDown(0.8);
        const top = pdf.y;
        text(label, { bold: true, size: 13, color: '#514568' });
        pdf.moveDown(0.25);
        return top;
      };
      const row = (label, value) => text(label + '  ·  ' + value);
      const left = 42;
      const width = pdf.page.width - 2 * left;
      const split = left + width * 0.52;
      const rightWidth = left + width - split;
      const divider = () => {
        pdf.moveTo(left, pdf.y).lineTo(left + width, pdf.y).lineWidth(0.6).strokeColor('#c7b7de').stroke();
      };
      const columns = (label, value, { bold = false, fraction = 0.73 } = {}) => {
        if (pdf.y > pdf.page.height - 76) pdf.addPage();
        const page = pdf.page, y = pdf.y;
        const right = left + width * fraction;
        pdf.x = right;
        text(value, { bold, align: 'right', width: left + width - right });
        const end = pdf.y;
        pdf.x = left;
        pdf.y = y;
        text(label, { bold, width: width * fraction - 10 });
        if (pdf.page === page) pdf.y = Math.max(pdf.y, end);
        pdf.x = left;
      };
      const scope = (features, prices = new Map(), { width, groupGap = 0 } = {}) => {
        const groups = new Set();
        for (const feature of features) {
          if (feature.category && !groups.has(feature.category)) {
            if (groups.size && groupGap) {
              pdf.moveDown(groupGap);
              if (pdf.y > pdf.page.height - 100) pdf.addPage();
            }
            groups.add(feature.category);
            text(feature.category, { bold: true, width });
          }
          const price = prices.get(feature.id);
          text([feature.title, price > 0 && money(price)].filter(Boolean).join('  ·  '), { width });
          for (const name of feature.subFeatures || []) text(name, { width });
          text(feature.description, { width });
        }
      };

      pdf.image(path.resolve(__dirname, '../assets/contract-logo.png'), left, 30, { fit: [136, 64] });
      if (arranged) {
        pdf.x = split;
        pdf.y = 42;
        text(title, { bold: true, size: 24, color: '#514568', align: 'right', width: rightWidth });
        [reference, ...dates].forEach(value => text(value, { align: 'right', width: rightWidth }));
        pdf.x = left;
      }
      pdf.y = 96;
      const issuerLines = issuer || [
        'Zero One Information Technology Inc.', 'Zone 12, Alta Tierra, Tiguma, Pagadian City',
        email + ' | +63 919 079 7137', 'TIN & Branch Code 801-375-987-00000'
      ];
      if (issuerLabel) text(issuerLabel + ' ', { bold: true, continued: true });
      issuerLines.forEach((line, index) => text(line, { bold: !issuerLabel && index === 0 }));
      if (!arranged) {
        pdf.moveDown();
        text(title, { bold: true, size: 24, color: '#514568' });
        text(reference, { bold: true });
        text(dates.filter(Boolean).join('  ·  '));
      }
      const recipientTop = heading(recipientHeading);
      if (arranged) {
        const recipientBodyTop = pdf.y;
        text(recipient.filter(Boolean).join('\n'), { width: split - left - 12 });
        if (recipientAside?.value) {
          const recipientBottom = pdf.y;
          pdf.x = split;
          pdf.y = recipientTop;
          const rightColumn = { align: 'right', width: rightWidth };
          text(recipientAside.heading, { ...rightColumn, bold: true, size: 13, color: '#514568' });
          pdf.y = recipientBodyTop;
          text(recipientAside.value, rightColumn);
          pdf.x = left;
          pdf.y = Math.max(pdf.y, recipientBottom);
        }
      } else {
        recipient.forEach(value => text(value));
      }

      draw({ pdf, text, heading, row, money, scope, divider, columns });
      if (footer) {
        const { start, count } = pdf.bufferedPageRange();
        for (let index = 0; index < count; index++) {
          pdf.switchToPage(start + index);
          pdf.page.margins.bottom = 0;
          const y = pdf.page.height - 25;
          pdf.font('Body').fontSize(7).fillColor('#72788B');
          pdf.text(footer, left, y, { width: width / 2 });
          pdf.text(`${index + 1} / ${count}`, left + width / 2, y, { width: width / 2, align: 'right' });
        }
      }
      pdf.end();
    } catch (error) {
      pdf.destroy();
      reject(error);
    }
  });
}

module.exports = { renderSalesDocumentPdf };
