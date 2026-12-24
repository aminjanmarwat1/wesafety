import assert from 'node:assert/strict';
import {cleanRespondentProfile} from '../lib/culture-respondent-profile.mjs';
assert.deepEqual(cleanRespondentProfile({mode:'anonymous',name:'Discard identity'}),{mode:'anonymous'});
assert.deepEqual(cleanRespondentProfile(undefined),{mode:'anonymous'});
assert.throws(()=>cleanRespondentProfile({mode:'identified',name:'A'}),/Acknowledge/);
assert.throws(()=>cleanRespondentProfile({mode:'identified',identityConsent:true}),/Enter your name/);
assert.throws(()=>cleanRespondentProfile({mode:'identified',name:'A',identityConsent:true,email:'bad'}),/valid email/);
assert.throws(()=>cleanRespondentProfile({mode:'identified',name:'A\nB',identityConsent:true}),/Invalid/);
const p=cleanRespondentProfile({mode:'identified',name:' Alice ',department:'Training',identityConsent:true,email:'alice@example.com'});assert.equal(p.name,'Alice');assert.equal(p.department,'Training');assert(p.noticeVersion);
console.log('PASS: personal information requires explicit identity acknowledgement, validates contact fields, and anonymous submissions discard identity.');

assert.throws(()=>cleanRespondentProfile({mode:'anonymous'},{required:true}),/Personal information/);assert.throws(()=>cleanRespondentProfile({mode:'identified',name:'A',identityConsent:true},{required:true}),/Department/);assert.throws(()=>cleanRespondentProfile({mode:'identified',name:'A',identityConsent:true,department:'Training',jobTitle:'Tutor'},{required:true}),/assessment date/);const timed=cleanRespondentProfile({mode:'identified',name:'A',identityConsent:true,department:'Training',jobTitle:'Tutor',assessedAt:'2026-10-14T10:00:00Z',timeZone:'Asia/Ho_Chi_Minh'},{required:true});assert.equal(timed.assessedAt,'2026-10-14T10:00:00.000Z');assert.equal(timed.timeZone,'Asia/Ho_Chi_Minh');console.log('PASS: new assessment submissions require personal fields and assessment time while historic anonymous records remain readable.');
