import axios from 'axios';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { jsLogger } from '@map-colonies/js-logger';
import { StatusCodes } from 'http-status-codes';
import { AppError } from '@map-colonies/3d-shared';
import { CatalogClient } from '@src/externalServices/catalog/catalogClient';
import type { ConfigType } from '@src/common/config';

vi.mock('axios');
const mockedAxios = vi.mocked(axios, true);

const configStub = { get: (): unknown => 'http://catalog' } as unknown as ConfigType;

describe('CatalogClient', function () {
  let client: CatalogClient;

  beforeEach(async function () {
    vi.clearAllMocks();
    client = new CatalogClient(configStub, await jsLogger({ enabled: false }));
  });

  it('should return the records found by the catalog service', async function () {
    mockedAxios.post.mockResolvedValue({ status: StatusCodes.OK, data: [{ id: '1', productName: 'paris' }] });

    const records = await client.findRecords({ productName: 'paris' });

    expect(records).toHaveLength(1);
    expect(records[0]?.id).toBe('1');
  });

  it('should throw an AppError when the catalog service fails', async function () {
    mockedAxios.post.mockRejectedValue(new Error('service down'));

    await expect(client.findRecords({ productName: 'paris' })).rejects.toThrow(AppError);
  });

  it('should throw an AppError when the catalog returns an unexpected status', async function () {
    mockedAxios.post.mockResolvedValue({ status: StatusCodes.NO_CONTENT, data: [] });

    await expect(client.findRecords({ productName: 'paris' })).rejects.toThrow('Problem with catalog during findRecords');
  });

  it('should throw an AppError when the catalog returns a non-array body', async function () {
    mockedAxios.post.mockResolvedValue({ status: StatusCodes.OK, data: { id: '1' } });

    await expect(client.findRecords({ productName: 'paris' })).rejects.toThrow('Problem with catalog during findRecords');
  });

  describe('getRecord', function () {
    it('should return the record', async function () {
      mockedAxios.get.mockResolvedValue({ status: StatusCodes.OK, data: { id: 'rec-1' } });

      await expect(client.getRecord('rec-1')).resolves.toEqual({ id: 'rec-1' });
      expect(mockedAxios.get.mock.calls[0]?.[0]).toBe('http://catalog/metadata/rec-1');
    });

    it('should return undefined when the catalog does not have the record', async function () {
      mockedAxios.get.mockResolvedValue({ status: StatusCodes.NOT_FOUND, data: { message: 'not found' } });

      await expect(client.getRecord('rec-1')).resolves.toBeUndefined();
    });

    it('should throw an AppError when the catalog service fails', async function () {
      mockedAxios.get.mockRejectedValue(new Error('service down'));

      await expect(client.getRecord('rec-1')).rejects.toThrow(AppError);
    });
  });

  describe('updateRecord', function () {
    it('should patch the record metadata', async function () {
      mockedAxios.patch.mockResolvedValue({ status: StatusCodes.OK });

      await client.updateRecord('rec-1', { description: 'x' });

      expect(mockedAxios.patch.mock.calls[0]).toEqual(['http://catalog/metadata/rec-1', { description: 'x' }]);
    });

    it('should throw an AppError when the catalog service fails', async function () {
      mockedAxios.patch.mockRejectedValue(new Error('service down'));

      await expect(client.updateRecord('rec-1', { description: 'x' })).rejects.toThrow(AppError);
    });
  });

  describe('changeStatus', function () {
    it('should patch the record status', async function () {
      mockedAxios.patch.mockResolvedValue({ status: StatusCodes.OK });

      await client.changeStatus('rec-1', 'PUBLISHED' as Parameters<CatalogClient['changeStatus']>[1]);

      expect(mockedAxios.patch.mock.calls[0]).toEqual(['http://catalog/metadata/status/rec-1', { productStatus: 'PUBLISHED' }]);
    });

    it('should throw an AppError when the catalog service fails', async function () {
      mockedAxios.patch.mockRejectedValue(new Error('service down'));

      await expect(client.changeStatus('rec-1', 'PUBLISHED' as Parameters<CatalogClient['changeStatus']>[1])).rejects.toThrow(AppError);
    });
  });
});
