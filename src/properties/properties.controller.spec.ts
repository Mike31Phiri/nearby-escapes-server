import { PropertiesController, propertyImageFileFilter } from './properties.controller';

describe('PropertiesController', () => {
  let calls: Record<string, jest.Mock>;
  let controller: PropertiesController;
  const user = { id: 'host1', role: 'HOST' } as any;
  const dto = { name: 'Cabin' } as any;

  beforeEach(() => {
    calls = {};
    const service = new Proxy({}, {
      get: (_target, key: string) => {
        calls[key] ||= jest.fn().mockResolvedValue({ method: key });
        return calls[key];
      },
    });
    controller = new PropertiesController(service as any);
  });

  it('accepts supported image MIME types and rejects unsupported uploads', () => {
    const accepted = jest.fn();
    propertyImageFileFilter({}, { mimetype: 'image/webp' } as any, accepted);
    expect(accepted).toHaveBeenCalledWith(null, true);

    const rejected = jest.fn();
    propertyImageFileFilter({}, { mimetype: 'application/pdf' } as any, rejected);
    expect(rejected).toHaveBeenCalledWith(expect.objectContaining({ message: 'Unsupported image type: application/pdf' }), false);
  });

  it('delegates discovery and public property reads', async () => {
    await expect(controller.findAll({ q: 'lake' } as any)).resolves.toEqual({ method: 'searchProperties' });
    expect(calls.searchProperties).toHaveBeenCalledWith({ q: 'lake' });
    await controller.getAvailableTags();
    await controller.filterProperties({ category: 'stay' } as any);
    await controller.getSampleImages('stay', '4');
    expect(calls.getSampleImages).toHaveBeenCalledWith('stay', 4);
    await controller.getUnitTags('stay', 's1');
    await controller.getUnitRecommendations('experience', 'e1');
    await controller.findByHost('h1');
    await controller.findOne('p1');
    await controller.getPropertyTags('p1');
    await controller.getPropertyRecommendations('p1');
    await controller.listStays('p1');
    await controller.listExperiences('p1');
    await controller.listTransports('p1');
    await controller.getStayPolicies('s1');
    await controller.getExperiencePolicies('e1');
    await controller.getTransportPolicies('t1');
    await controller.getPropertyPolicies('p1');
  });

  it('delegates host property and draft operations with the caller identity', async () => {
    await controller.createUnified(user, dto);
    await controller.getMyDrafts(user);
    await controller.getMyDraftById(user, 'p1');
    await controller.getMyProperties(user, 'ACTIVE' as any);
    await controller.saveDraft(user, dto);
    await controller.create(user, dto);
    await controller.update(user, 'p1', dto);
    await controller.updateDraft(user, 'p1', dto);
    await controller.updateStatus(user, 'p1', dto);
    await controller.adjustInventory(user, 'p1', dto);
    await controller.updatePricing(user, 'p1', dto);
    await controller.saveWizardStep(user, 'p1', '2', dto);
    await controller.publish(user, 'p1');
    await controller.remove(user, 'p1');
    expect(calls.createUnifiedListing).toHaveBeenCalledWith('host1', dto);
    expect(calls.findDraftsByHost).toHaveBeenCalledWith('host1');
    expect(calls.findDraftById).toHaveBeenCalledWith('p1', 'host1');
    expect(calls.findByHost).toHaveBeenCalledWith('host1', 'ACTIVE');
    expect(calls.saveDraft).toHaveBeenCalledWith('host1', dto);
    expect(calls.createProperty).toHaveBeenCalledWith('host1', dto);
    expect(calls.update).toHaveBeenCalledWith('p1', 'host1', dto);
    expect(calls.updateDraft).toHaveBeenCalledWith('p1', 'host1', dto);
    expect(calls.updateListingStatus).toHaveBeenCalledWith('p1', 'host1', undefined);
    expect(calls.adjustInventoryCount).toHaveBeenCalledWith('p1', 'host1', dto);
    expect(calls.updatePropertyPricing).toHaveBeenCalledWith('p1', 'host1', dto);
    expect(calls.saveWizardStep).toHaveBeenCalledWith('p1', 'host1', 2, dto);
    expect(calls.publishListing).toHaveBeenCalledWith('p1', 'host1');
    expect(calls.remove).toHaveBeenCalledWith('p1', 'host1');
  });

  it('delegates vertical-unit CRUD operations', async () => {
    await controller.addStay(user, 'p1', dto);
    await controller.updateStay(user, 'p1', 's1', dto);
    await controller.removeStay(user, 'p1', 's1');
    await controller.addExperience(user, 'p1', dto);
    await controller.updateExperience(user, 'p1', 'e1', dto);
    await controller.removeExperience(user, 'p1', 'e1');
    await controller.addTransport(user, 'p1', dto);
    await controller.updateTransport(user, 'p1', 't1', dto);
    await controller.removeTransport(user, 'p1', 't1');
    expect(calls.addStay).toHaveBeenCalledWith('p1', 'host1', dto);
    expect(calls.updateStay).toHaveBeenCalledWith('p1', 's1', 'host1', dto);
    expect(calls.removeStay).toHaveBeenCalledWith('p1', 's1', 'host1');
    expect(calls.addExperience).toHaveBeenCalledWith('p1', 'host1', dto);
    expect(calls.updateExperience).toHaveBeenCalledWith('p1', 'e1', 'host1', dto);
    expect(calls.removeExperience).toHaveBeenCalledWith('p1', 'e1', 'host1');
    expect(calls.addTransport).toHaveBeenCalledWith('p1', 'host1', dto);
    expect(calls.updateTransport).toHaveBeenCalledWith('p1', 't1', 'host1', dto);
    expect(calls.removeTransport).toHaveBeenCalledWith('p1', 't1', 'host1');
  });

  it('delegates images, amenity, rule, policy, tag, and recommendation management', async () => {
    const files = [{ originalname: 'pic.jpg' }] as any;
    await controller.addImages(user, 'p1', files);
    await controller.removeImage(user, 'p1', dto);
    await controller.addAmenity(user, 'p1', dto);
    await controller.removeAmenity(user, 'p1', 'a1');
    await controller.addRule(user, 'p1', dto);
    await controller.removeRule(user, 'p1', 'r1');
    await controller.addStayPolicy(user, 's1', dto);
    await controller.setStayPolicies(user, 's1', dto);
    await controller.addExperiencePolicy(user, 'e1', dto);
    await controller.setExperiencePolicies(user, 'e1', dto);
    await controller.addTransportPolicy(user, 't1', dto);
    await controller.setTransportPolicies(user, 't1', dto);
    await controller.updatePropertyPolicy(user, 'pol1', dto);
    await controller.removePropertyPolicy(user, 'pol1');
    await controller.addPropertyTag(user, 'p1', dto);
    await controller.setPropertyTags(user, 'p1', dto);
    await controller.removeTag(user, 'tag1');
    await controller.addPropertyRecommendation(user, 'p1', dto);
    await controller.setPropertyRecommendations(user, 'p1', dto);
    await controller.removeRecommendation(user, 'rec1');
    await controller.setUnitTags(user, 'stay', 's1', dto);
    await controller.setUnitRecommendations(user, 'transport', 't1', dto);
    await controller.updatePropertyPolicies(user, 'p1', dto);

    expect(calls.uploadPropertyImages).toHaveBeenCalledWith('p1', 'host1', files);
    expect(calls.removeImage).toHaveBeenCalledWith('p1', 'host1', undefined);
    expect(calls.addAmenity).toHaveBeenCalledWith('p1', 'host1', dto.name, undefined);
    expect(calls.removeRule).toHaveBeenCalledWith('p1', 'host1', 'r1');
    expect(calls.addUnitPolicy).toHaveBeenCalledWith('stay', 's1', 'host1', dto);
    expect(calls.setUnitPolicies).toHaveBeenCalledWith('experience', 'e1', 'host1', dto);
    expect(calls.updateUnitPolicy).toHaveBeenCalledWith('pol1', 'host1', dto);
    expect(calls.setTags).toHaveBeenCalledWith('property', 'p1', 'host1', dto.tags);
    expect(calls.addRecommendation).toHaveBeenCalledWith('property', 'p1', 'host1', dto);
    expect(calls.setRecommendations).toHaveBeenCalledWith('transport', 't1', 'host1', dto.recommendations);
    expect(calls.updatePropertyPolicies).toHaveBeenCalledWith('p1', 'host1', dto);
  });
});
