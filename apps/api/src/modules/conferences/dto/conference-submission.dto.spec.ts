import { validate } from 'class-validator';
import {
  CreateConferenceSubmissionDto,
  UpdateConferenceSubmissionDto,
} from './conference-submission.dto';

describe.each([
  ['create', CreateConferenceSubmissionDto],
  ['update', UpdateConferenceSubmissionDto],
] as const)('%s conference submission type', (_label, Dto) => {
  it.each([
    ['By invitation', 'By invitation', true],
    ['Full paper', 'Full paper', true],
    ['null', null, true],
    ['omitted', undefined, true],
    ['unknown type', 'By invite', false],
    ['lowercase spelling', 'by invitation', false],
  ])('%s', async (_description, submissionType, valid) => {
    const input = new Dto();
    if (submissionType !== undefined) {
      Object.assign(input, { submissionType });
    }

    const errors = await validate(input);
    const typeErrors = errors.filter(
      (error) => error.property === 'submissionType',
    );

    expect(typeErrors.length === 0).toBe(valid);
  });
});
