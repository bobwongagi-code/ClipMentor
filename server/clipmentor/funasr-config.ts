import {getKey} from '../keystore';

export const missingAsrKey = 'ClipMentor Fun-ASR server credential is not configured';
export const invalidAsrEndpoint = 'ClipMentor Fun-ASR Singapore endpoint is not configured';

export function funAsrConfigurationError(key = getKey('CLIPMENTOR_FUNASR_API_KEY'), endpoint = getKey('CLIPMENTOR_FUNASR_ENDPOINT')) {
  if (!key) return missingAsrKey;
  if (!/^https:\/\/[a-z0-9-]+\.ap-southeast-1\.maas\.aliyuncs\.com\/api\/v1\/services\/aigc\/multimodal-generation\/generation$/.test(endpoint)) return invalidAsrEndpoint;
}
