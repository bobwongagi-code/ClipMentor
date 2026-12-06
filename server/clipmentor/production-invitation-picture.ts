import type {TeachingPacket} from '../../src/clipmentor/production-gate';
import type {ProductionTask} from './production-types';

export function authorInvitationPicture(packet:Pick<TeachingPacket,'delivery_sections'>,scope:ProductionTask['input']['panelDelivery']){
 const picture=packet.delivery_sections?.find(section=>section.section_id==='new_contact')?.picture;
 if(!scope||scope.audience==='existing_partner'||!picture
  ||!['product_commission','recruitment_card'].includes(picture.layout?.kind??''))return;
 if(picture.asset_id!==scope.ctaAssetId||picture.sha256!==scope.ctaAssetHash)
  throw Error('delivery_invitation_registration_mismatch');
 return picture;
}
