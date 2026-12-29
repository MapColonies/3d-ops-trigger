import axios from 'axios';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { jsLogger } from '@map-colonies/js-logger';
import { StatusCodes } from 'http-status-codes';
import { AppError } from '@map-colonies/3d-shared';
import { ExtractableClient } from '@src/externalServices/extractable/extractableClient';
import type { ConfigType } from '@src/common/config';

vi.mock('axios');
const mockedAxios = vi.mocked(axios, true);

const configStub = { get: (): unknown => 'http://extractable' } as unknown as ConfigType;

describe('ExtractableClient', function () {
  let client: ExtractableClient;

  beforeEach(async function () {
    vi.clearAllMocks();
    client = new ExtractableClient(configStub, await jsLogger({ enabled: false }));
  });

  it('should return true when extractable-management has the record', async function () {
    mockedAxios.get.mockResolvedValue({ status: StatusCodes.OK });

    await expect(client.isRecordExtractable('paris city')).resolves.toBe(true);
    expect(mockedAxios.get.mock.calls[0]?.[0]).toBe('http://extractable/records/paris%20city');
  });

  it('should return false when extractable-management does not have the record', async function () {
    mockedAxios.get.mockResolvedValue({ status: StatusCodes.NOT_FOUND });

    await expect(client.isRecordExtractable('paris')).resolves.toBe(false);
  });

  it('should throw an AppError when extractable-management fails', async function () {
    mockedAxios.get.mockRejectedValue(new Error('service down'));

    await expect(client.isRecordExtractable('paris')).rejects.toThrow(AppError);
  });
});
