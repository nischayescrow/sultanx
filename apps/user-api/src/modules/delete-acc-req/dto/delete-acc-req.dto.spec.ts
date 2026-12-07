import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import {
  CreateDeleteAccReqDto,
  UpdateDeleteAccReqDto,
} from './create-delete-acc-req.dto';
import { DeleteAccReqStatus } from '../schema/delete-acc-req.schema';

const MONGO = '507f1f77bcf86cd799439011';

describe('DeleteAccReq DTOs (unit)', () => {
  it('CreateDeleteAccReqDto accepts valid payload', async () => {
    const errors = await validateDto(CreateDeleteAccReqDto, {
      userId: MONGO,
      deleteAt: new Date().toISOString(),
      status: DeleteAccReqStatus.PENDING,
      requestedAt: new Date().toISOString(),
    });
    expect(errors).toHaveLength(0);
  });

  it('CreateDeleteAccReqDto rejects invalid userId', async () => {
    const errors = await validateDto(CreateDeleteAccReqDto, {
      userId: 'bad',
      deleteAt: new Date().toISOString(),
    });
    expect(hasErrorOn(errors, 'userId')).toBe(true);
  });

  it('UpdateDeleteAccReqDto accepts partial', async () => {
    const errors = await validateDto(UpdateDeleteAccReqDto, {
      status: DeleteAccReqStatus.CANCELLED,
    });
    expect(errors).toHaveLength(0);
  });
});
