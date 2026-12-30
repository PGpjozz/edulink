import { it } from 'node:test';
import assert from 'node:assert/strict';
import { enquiryEmailHtml } from '../../lib/email';

const enquiry = {
    name: 'Thandi <b>M</b>', email: 'thandi@example.com', message: 'Hello <a href="https://bad.example">click</a>',
    school: 'Hillside & Sons', role: null, phone: null, learners: 300, enquiriesUrl: 'https://app.example/dashboard/provider/enquiries',
};

it('shows what a website visitor typed as plain text, never as HTML', () => {
    const html = enquiryEmailHtml(enquiry);
    assert.ok(html.includes('Thandi &lt;b&gt;M&lt;/b&gt;') && html.includes('Hillside &amp; Sons') && html.includes('300'));
    assert.ok(!html.includes('<b>M') && !html.includes('href="https://bad.example"'));
});

it('leaves out what the visitor did not fill in', () => {
    const html = enquiryEmailHtml(enquiry);
    assert.ok(!html.includes('Role:') && !html.includes('Phone:') && !html.includes('null'));
});
