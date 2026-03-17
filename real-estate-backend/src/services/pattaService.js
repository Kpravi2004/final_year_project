const puppeteer = require('puppeteer');
const fs = require('fs');
const path = require('path');

class PattaService {
    constructor() {
        this.sessions = new Map(); // In-memory store; replace with Redis in production
    }

    /**
     * Step 1: Start the verification process – navigate to portal, fill form, get CAPTCHA
     */
    async initPattaFetch(pattaData) {
        const { district, taluk, village, pattaNumber } = pattaData;
        const browser = await puppeteer.launch({
            headless: false, // set to true in production, but false helps see CAPTCHA
            args: ['--no-sandbox', '--disable-setuid-sandbox']
        });
        const page = await browser.newPage();
        await page.goto('https://eservices.tn.gov.in/eservices/index.html', {
            waitUntil: 'networkidle2'
        });

        // Navigate to Patta / FMB / Chitta view
        await page.click('a[href*="patta"]'); // Adjust selector if needed
        await page.waitForSelector('select[name="district"]');

        // Fill form
        await page.select('select[name="district"]', district);
        // Wait for taluk options to load (they are populated via AJAX)
        await page.waitForSelector(`select[name="taluk"] option[value="${taluk}"]`);
        await page.select('select[name="taluk"]', taluk);
        await page.waitForSelector(`select[name="village"] option[value="${village}"]`);
        await page.select('select[name="village"]', village);
        await page.type('input[name="pattaNo"]', pattaNumber);

        // Get CAPTCHA image
        const captchaImg = await page.$('img[src*="captcha"]');
        if (!captchaImg) throw new Error('CAPTCHA image not found');
        const captchaSrc = await captchaImg.getProperty('src');
        const captchaUrl = await captchaSrc.jsonValue();

        // Download CAPTCHA image to serve to frontend
        const captchaBuffer = await page.screenshot({ element: captchaImg, encoding: 'binary' });
        const captchaPath = path.join(__dirname, '../../uploads/captcha', `${Date.now()}.png`);
        fs.writeFileSync(captchaPath, captchaBuffer);
        const captchaFileUrl = `/uploads/captcha/${path.basename(captchaPath)}`;

        // Store session data
        const sessionId = this._generateSessionId();
        this.sessions.set(sessionId, {
            browser,
            page,
            captchaPath,
            expires: Date.now() + 10 * 60 * 1000 // 10 minutes
        });

        return {
            sessionId,
            captchaUrl: captchaFileUrl,
            message: 'CAPTCHA required'
        };
    }

    /**
     * Step 2: Submit CAPTCHA and mobile number, request OTP
     */
    async submitCaptcha(sessionId, captchaText, mobileNumber) {
        const session = this.sessions.get(sessionId);
        if (!session) throw new Error('Session expired or invalid');
        const { page } = session;

        // Enter CAPTCHA
        await page.type('input[name="captcha"]', captchaText);
        await page.click('button[type="submit"]'); // Submit form

        // Wait for mobile number input (OTP request page)
        await page.waitForSelector('input[name="mobileNo"]', { timeout: 10000 });

        // Enter mobile number
        await page.type('input[name="mobileNo"]', mobileNumber);
        await page.click('button[type="submit"]'); // Request OTP

        // Wait for OTP input field
        await page.waitForSelector('input[name="otp"]', { timeout: 10000 });

        return { message: 'OTP sent to mobile' };
    }

    /**
     * Step 3: Submit OTP and retrieve land details
     */
    async submitOTP(sessionId, otp, propertyId) {
        const session = this.sessions.get(sessionId);
        if (!session) throw new Error('Session expired or invalid');
        const { page, browser } = session;

        // Enter OTP
        await page.type('input[name="otp"]', otp);
        await page.click('button[type="submit"]');

        // Wait for results page – adjust selectors based on actual portal
        await page.waitForSelector('.patta-details', { timeout: 15000 });

        // Extract data
        const details = await page.evaluate(() => {
            const getText = (selector) => document.querySelector(selector)?.textContent?.trim() || '';
            return {
                ownerName: getText('.owner-name'),
                surveyNumber: getText('.survey-number'),
                area: getText('.land-area'),
                fmbLink: document.querySelector('a.download-fmb')?.href
            };
        });

        // Download FMB sketch if available
        let fmbPath = null;
        if (details.fmbLink) {
            const fmbPage = await browser.newPage();
            await fmbPage.goto(details.fmbLink, { waitUntil: 'networkidle2' });
            // Assuming it's a PDF, we can save it
            const pdfBuffer = await fmbPage.pdf({ format: 'A4' });
            fmbPath = path.join(__dirname, '../../uploads/fmb', `${propertyId}-${Date.now()}.pdf`);
            fs.writeFileSync(fmbPath, pdfBuffer);
            await fmbPage.close();
        }

        // Clean up
        await browser.close();
        this.sessions.delete(sessionId);
        fs.unlinkSync(session.captchaPath); // remove captcha image

        return {
            ...details,
            fmbUrl: fmbPath ? `/uploads/fmb/${path.basename(fmbPath)}` : null
        };
    }

    _generateSessionId() {
        return 'sess_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
    }
}

module.exports = new PattaService();