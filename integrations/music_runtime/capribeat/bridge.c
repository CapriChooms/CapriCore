// SPDX-License-Identifier: GPL-3.0-only
// One owner per contiguous stream. Never pass a partial hop to BTT.
#include <stdlib.h>
#include "BTT.h"
#include "up16.h"

#ifdef _WIN32
#define API __declspec(dllexport)
#else
#define API __attribute__((visibility("default")))
#endif

typedef struct {
    BTT *engine;
    Table16 table;
    Up16 fir;
    float hop[128];
    unsigned used;
    uint64_t stamp, previous;
} Tracker;

static void beat(void *opaque, unsigned long long stamp) {
    Tracker *s = opaque;
    s->previous = s->stamp;
    s->stamp = stamp;
}

API Tracker *capri_create(void) {
    Tracker *s = calloc(1, sizeof(*s));
    if (!s) return NULL;
    s->engine = btt_new_default();
    if (!s->engine) {
        free(s);
        return NULL;
    }
    table16(&s->table);
    reset16(&s->fir);
    btt_set_beat_tracking_callback(s->engine, beat, s);
    return s;
}

API void capri_destroy(Tracker *s) {
    if (!s) return;
    btt_destroy(s->engine);
    free(s);
}

static void collect(void *opaque, float value, uint64_t index, uint64_t ready) {
    Tracker *s = opaque;
    (void)index;
    (void)ready;
    s->hop[s->used++] = value;
    if (s->used == 128) {
        btt_process(s->engine, s->hop, 128);
        s->used = 0;
    }
}

// Return period and two recent predicted beat positions, all at 44100 Hz.
API int capri_feed(Tracker *s, const float *pcm, unsigned count, uint64_t *beats) {
    if (!s || !pcm || !beats || !count || count > 16000) return -1;
    if (push16(&s->fir, &s->table, pcm, count, collect, s)) return -1;
    beats[0] = s->previous;
    beats[1] = s->stamp;
    return btt_get_beat_period_audio_samples(s->engine);
}
