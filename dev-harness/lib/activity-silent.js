'use strict';
// The record of what was done (src/10c-activity-record.js) for tests that run single functions of the server in a world of their own:
// it takes everything and writes nothing. What the record says is tested in unit/activity-record.test.js and activity-record.e2e.js.
module.exports = Object.freeze({ record() {}, turnBegins: () => ({ over() {} }), turnDid() {}, decided() {}, settingsChanged() {}, threadRights: () => ({}), threadChanged() {}, stewardDid() {}, crewBegan() {}, crewEnded() {}, useOf: () => 'other' });
