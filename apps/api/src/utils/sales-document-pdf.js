const path = require('node:path');
const PDFDocument = require('pdfkit');

function renderSalesDocumentPdf({ reference, title, pdfTitle, email, dates, recipient, recipientHeading, currency, arranged = false, project }, draw) {
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({
      size: 'A4', margin: 42, info: { Title: pdfTitle, Author: 'Zero One Information Technology Inc.' }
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
          .fontSize(options.size || 11).text(value, { lineGap: 3, align: options.align, width: options.width });
      };
      const heading = label => {
        if (pdf.y > pdf.page.height - 95) pdf.addPage();
        pdf.moveDown(0.8);
        text(label, { bold: true, size: 13, color: '#514568' });
        pdf.moveDown(0.25);
      };
      const row = (label, value) => text(label + '  ·  ' + value);
      const left = 42;
      const width = pdf.page.width - 2 * left;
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
      const scope = (features, prices = new Map()) => {
        if (!features.length) return;
        heading('Features & Scope of Work');
        const groups = new Set();
        for (const feature of features) {
          if (feature.category && !groups.has(feature.category)) {
            groups.add(feature.category);
            text(feature.category, { bold: true });
          }
          const price = prices.get(feature.id);
          text([feature.title, price > 0 && money(price)].filter(Boolean).join('  ·  '));
          for (const name of feature.subFeatures || []) text(name);
          text(feature.description);
        }
      };

      pdf.image(path.resolve(__dirname, '../assets/contract-logo.png'), left, 30, { fit: [136, 64] });
      if (arranged) {
        const split = left + width * 0.52;
        const rightWidth = left + width - split;
        pdf.x = split;
        pdf.y = 42;
        text(title, { bold: true, size: 24, color: '#514568', align: 'right', width: rightWidth });
        [reference, ...dates].forEach(value => text(value, { align: 'right', width: rightWidth }));
        pdf.x = left;
      }
      pdf.y = 96;
      text('Zero One Information Technology Inc.', { bold: true });
      text('Zone 12, Alta Tierra, Tiguma, Pagadian City');
      text(email + ' | +63 919 079 7137');
      text('TIN & Branch Code 801-375-987-00000');
      if (!arranged) {
        pdf.moveDown();
        text(title, { bold: true, size: 24, color: '#514568' });
        text(reference, { bold: true });
        text(dates.filter(Boolean).join('  ·  '));
      }
      heading(recipientHeading);
      if (arranged) {
        columns(recipient.filter(Boolean).join('\n'), project && 'Project: ' + project, { fraction: 0.52 });
      } else {
        recipient.forEach(value => text(value));
      }

      draw({ pdf, text, heading, row, money, scope, divider, columns });
      pdf.end();
    } catch (error) {
      pdf.destroy();
      reject(error);
    }
  });
}

module.exports = { renderSalesDocumentPdf };
