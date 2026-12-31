// Host reference only. No guest authority or tenant sandbox is supplied here.
#include "host_admission.h"
#include <stdio.h>
#ifndef ADMISSION_PREDICATE
#define ADMISSION_PREDICATE atto_host_allows_v1
#endif

int main(void) {
    const atto_actor_v1 owner = {5, 7};
    const atto_binding_v1 direct = {ATTO_DIRECT_V1, 0, {0, 0}, {9, 11}};
    const atto_binding_v1 hosted = {ATTO_HOSTED_V1, 0, {13, 15}, {9, 11}};
    const atto_host_domain_v1 domains[] = {
        {{13, 15}, 1}, {{13, 15}, 0}, {{13, 16}, 1}, {{14, 15}, 1}, {{13, 15}, 2}
    };
    unsigned checked = 0, admitted = 0;
    for (unsigned placement = 0; placement < 2; ++placement) {
        const atto_binding_v1 binding = placement ? hosted : direct;
        for (unsigned domain = 0; domain < 6; ++domain) {
            const atto_host_domain_v1 *record = domain ? &domains[domain - 1] : NULL;
            for (unsigned trust = 0; trust < 3; ++trust) {
                for (unsigned live = 0; live < 3; ++live) {
                    for (unsigned mutation = 0; mutation < 18; ++mutation) {
                        atto_binding_v1 request = binding;
                        atto_host_grant_v1 grant = {owner, binding, 100, live, trust};
                        const atto_host_grant_v1 *issued = &grant;
                        atto_actor_v1 actor = owner;
                        uint64_t now = 99;
                        switch (mutation) {
                        case 0: break;
                        case 1: ++actor.slot; break;
                        case 2: ++actor.generation; break;
                        case 3: ++request.admission.slot; break;
                        case 4: ++request.admission.generation; break;
                        case 5: ++request.tenant.slot; break;
                        case 6: ++request.tenant.generation; break;
                        case 7: request = placement ? direct : hosted; break;
                        case 8: request.reserved = 1; break;
                        case 9: grant.binding.reserved = 1; break;
                        case 10: now = 100; break;
                        case 11: now = UINT64_MAX; break;
                        case 12: issued = NULL; break;
                        case 13: actor.slot = grant.owner.slot = 0; break;
                        case 14: actor.generation = grant.owner.generation = 0; break;
                        case 15: request.admission.slot = grant.binding.admission.slot = 0; break;
                        case 16: request.admission.generation = grant.binding.admission.generation = 0; break;
                        case 17: request.placement = grant.binding.placement = 3; break;
                        }
                        // Only two unmutated tuples are admissible in this unqualified host.
                        const int expected = mutation == 0 && trust == 1 && live == 1 && domain == placement;
                        const int result = ADMISSION_PREDICATE(issued, record, actor, request, now);
                        if (result != expected) {
                            fprintf(stderr, "placement=%u domain=%u trust=%u live=%u mutation=%u expected=%d actual=%d\n",
                                    placement, domain, trust, live, mutation, expected, result);
                            return 1;
                        }
                        ++checked;
                        admitted += (unsigned)result;
                    }
                }
            }
        }
    }
    printf("HOST_REFERENCE_ONLY checked=%u admitted=%u\n", checked, admitted);
    return checked == 1944 && admitted == 2 ? 0 : 1;
}
