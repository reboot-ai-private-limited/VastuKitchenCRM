import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  classifyProposalFileKind,
  extensionOf,
  MAX_PROPOSAL_DOC_BYTES,
  niceProposalFileName,
  resourceTypeForProposalFile,
  validateProposalDocument,
} from './proposal-file-helpers';

describe('proposal-file-helpers', () => {
  it('classifies PDFs, images, videos, office docs, and generic files', () => {
    assert.equal(classifyProposalFileKind({ name: 'quote.pdf', mimeType: 'application/pdf' }), 'PDF');
    assert.equal(classifyProposalFileKind({ name: 'quote.PDF' }), 'PDF');
    assert.equal(classifyProposalFileKind({ name: 'render.png', mimeType: 'image/png' }), 'IMAGE');
    assert.equal(classifyProposalFileKind({ name: 'walkthrough.mp4', mimeType: 'video/mp4' }), 'VIDEO');
    assert.equal(classifyProposalFileKind({ name: 'boq.xlsx' }), 'DOC');
    assert.equal(
      classifyProposalFileKind({
        name: 'spec.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
      'DOC',
    );
    assert.equal(classifyProposalFileKind({ name: 'archive.zip', mimeType: 'application/zip' }), 'FILE');
  });

  it('extracts lowercase extensions and clean display names', () => {
    assert.equal(extensionOf('Kitchen Plan.PDF'), 'pdf');
    assert.equal(extensionOf('no-extension'), undefined);
    assert.equal(niceProposalFileName('Kitchen 3D View.pdf'), 'Kitchen 3D View');
    assert.equal(niceProposalFileName('.pdf', 'Proposal document'), 'Proposal document');
  });

  it('validates file name and 25 MB size cap', () => {
    assert.equal(validateProposalDocument({ name: 'quote.pdf', size: 1024 }), null);
    assert.equal(validateProposalDocument({ name: 'quote.pdf', size: MAX_PROPOSAL_DOC_BYTES }), null);
    assert.match(
      validateProposalDocument({ name: 'huge.pdf', size: MAX_PROPOSAL_DOC_BYTES + 1 }) ?? '',
      /over 25 MB/,
    );
    assert.match(validateProposalDocument({ name: '   ', size: 10 }) ?? '', /missing/i);
  });

  it('chooses the right Cloudinary resource type', () => {
    assert.equal(resourceTypeForProposalFile('VIDEO', 'raw'), 'video');
    assert.equal(resourceTypeForProposalFile('PDF', 'image'), 'image');
    assert.equal(resourceTypeForProposalFile('PDF', undefined), 'raw');
    assert.equal(resourceTypeForProposalFile('DOC', 'raw'), 'raw');
    assert.equal(resourceTypeForProposalFile('IMAGE', undefined), 'image');
  });
});
