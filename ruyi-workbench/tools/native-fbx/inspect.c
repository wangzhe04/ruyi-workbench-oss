#include "vendor/ufbx.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#ifdef _WIN32
#include <io.h>
#include <fcntl.h>
#endif

#define MAX_SOURCE (128u * 1024u * 1024u)
#define MAX_POINTS 1000000u
#define SIDE 256

static void string(ufbx_string value)
{
    size_t n = value.length > 200 ? 200 : value.length;
    while (n && n < value.length && ((unsigned char)value.data[n] & 0xc0) == 0x80) --n;
    putchar('"');
    for (size_t i = 0; i < n; ++i) {
        unsigned char ch = (unsigned char)value.data[i];
        if (ch == '\\' || ch == '"') { putchar('\\'); putchar(ch); }
        else if (ch < 32) printf("\\u%04x", ch);
        else putchar(ch);
    }
    putchar('"');
}

static void number(double value)
{
    if (isfinite(value)) printf("%.12g", value); else fputs("null", stdout);
}

static void vector(double x, double y, double z)
{
    putchar('['); number(x); putchar(','); number(y); putchar(','); number(z); putchar(']');
}

static const char *axis(ufbx_coordinate_axis value)
{
    switch (value) {
    case UFBX_COORDINATE_AXIS_POSITIVE_X: return "+X";
    case UFBX_COORDINATE_AXIS_NEGATIVE_X: return "-X";
    case UFBX_COORDINATE_AXIS_POSITIVE_Y: return "+Y";
    case UFBX_COORDINATE_AXIS_NEGATIVE_Y: return "-Y";
    case UFBX_COORDINATE_AXIS_POSITIVE_Z: return "+Z";
    case UFBX_COORDINATE_AXIS_NEGATIVE_Z: return "-Z";
    default: return "unknown";
    }
}

static void node_row(const ufbx_node *node, const ufbx_anim_stack *animation, double time)
{
    printf("{\"id\":%u,\"parentId\":", node->element_id);
    if (node->parent) printf("%u", node->parent->element_id); else fputs("null", stdout);
    fputs(",\"name\":", stdout); string(node->name);
    printf(",\"kind\":\"%s\",\"childCount\":%zu", node->bone ? "bone" : node->mesh ? "mesh" :
        node->camera ? "camera" : node->light ? "light" : node->is_root ? "root" : "other", node->children.count);
    if (node->mesh) printf(",\"vertices\":%zu,\"polygons\":%zu,\"triangles\":%zu,\"skinDeformers\":%zu,\"materials\":%zu",
        node->mesh->num_vertices, node->mesh->num_faces, node->mesh->num_triangles, node->mesh->skin_deformers.count, node->materials.count);
    if (node->mesh) {
        fputs(",\"materialIds\":[", stdout);
        for (size_t i = 0; i < node->materials.count && i < 32; ++i) {
            if (i) putchar(',');
            printf("%u", node->materials.data[i]->element_id);
        }
        fputs("],\"boneIds\":[", stdout);
        size_t listed = 0;
        for (size_t i = 0; i < node->mesh->skin_deformers.count && listed < 32; ++i) {
            const ufbx_skin_deformer *skin = node->mesh->skin_deformers.data[i];
            for (size_t j = 0; j < skin->clusters.count && listed < 32; ++j) {
                const ufbx_node *bone = skin->clusters.data[j]->bone_node;
                if (!bone) continue;
                if (listed++) putchar(',');
                printf("%u", bone->element_id);
            }
        }
        printf("],\"referencesMayBePartial\":%s", listed == 32 || node->materials.count > 32 ? "true" : "false");
    }
    const ufbx_transform tf = animation ? ufbx_evaluate_transform(animation->anim, node, time) : node->local_transform;
    fputs(",\"translation\":", stdout); vector(tf.translation.x, tf.translation.y, tf.translation.z);
    fputs(",\"scale\":", stdout); vector(tf.scale.x, tf.scale.y, tf.scale.z);
    fputs(",\"rotationQuaternion\":[", stdout);
    number(tf.rotation.x); putchar(','); number(tf.rotation.y); putchar(',');
    number(tf.rotation.z); putchar(','); number(tf.rotation.w); fputs("]}", stdout);
}

static size_t collect(const ufbx_scene *scene, uint32_t selected, double lo[3], double hi[3])
{
    size_t count = 0;
    for (size_t i = 0; i < scene->nodes.count && count < MAX_POINTS; ++i) {
        const ufbx_node *node = scene->nodes.data[i];
        if (!node->mesh || (selected && node->element_id != selected)) continue;
        for (size_t j = 0; j < node->mesh->vertices.count && count < MAX_POINTS; ++j) {
            const ufbx_vec3 p = ufbx_transform_position(&node->geometry_to_world, node->mesh->vertices.data[j]);
            const double c[] = {p.x, p.y, p.z};
            if (!isfinite(c[0]) || !isfinite(c[1]) || !isfinite(c[2])) continue;
            if (fabs(c[0]) > 1e15 || fabs(c[1]) > 1e15 || fabs(c[2]) > 1e15) continue;
            for (size_t k = 0; k < 3; ++k) {
                if (!count || c[k] < lo[k]) lo[k] = c[k];
                if (!count || c[k] > hi[k]) hi[k] = c[k];
            }
            ++count;
        }
    }
    return count;
}

static void segment(unsigned char *pixels, int x, int y, int to_x, int to_y)
{
    const int dx = abs(to_x - x), dy = -abs(to_y - y);
    const int step_x = x < to_x ? 1 : -1, step_y = y < to_y ? 1 : -1;
    int error = dx + dy;
    for (;;) {
        pixels[y * SIDE + x] = 40;
        if (x == to_x && y == to_y) break;
        const int twice = 2 * error;
        if (twice >= dy) { error += dy; x += step_x; }
        if (twice <= dx) { error += dx; y += step_y; }
    }
}

static int project(ufbx_vec3 point, const double center[3], double scale, int h, int v, int *x, int *y)
{
    const double c[] = {point.x, point.y, point.z};
    const double fx = (c[h] - center[h]) * scale + (SIDE - 1) / 2.0;
    const double fy = (SIDE - 1) / 2.0 - (c[v] - center[v]) * scale;
    if (!isfinite(fx) || !isfinite(fy) || fx < 0 || fy < 0 || fx >= SIDE - 0.5 || fy >= SIDE - 0.5) return 0;
    *x = (int)lround(fx); *y = (int)lround(fy);
    return 1;
}

static void preview(const ufbx_scene *scene, uint32_t selected, const double lo[3], const double hi[3], int h, int v)
{
    static unsigned char pixels[SIDE * SIDE];
    static char hex[2 * SIDE * SIDE];
    const char *digits = "0123456789abcdef";
    memset(pixels, 247, sizeof(pixels));
    const double scale = (SIDE - 24.0) / fmax(fmax(fmax(hi[0] - lo[0], hi[1] - lo[1]), hi[2] - lo[2]), 1e-12);
    const double center[] = {(hi[0] + lo[0]) / 2, (hi[1] + lo[1]) / 2, (hi[2] + lo[2]) / 2};
    size_t remaining = 150000;
    for (size_t i = 0; i < scene->nodes.count && remaining; ++i) {
        const ufbx_node *node = scene->nodes.data[i];
        const ufbx_mesh *mesh = node->mesh;
        if (!mesh || (selected && node->element_id != selected)) continue;
        for (size_t j = 0; j < mesh->faces.count && remaining; ++j) {
            const ufbx_face face = mesh->faces.data[j];
            for (size_t k = 0; k < face.num_indices && remaining; ++k, --remaining) {
                const size_t a = face.index_begin + k, b = face.index_begin + (k + 1) % face.num_indices;
                if (a >= mesh->vertex_indices.count || b >= mesh->vertex_indices.count) continue;
                const size_t ai = mesh->vertex_indices.data[a], bi = mesh->vertex_indices.data[b];
                if (ai >= mesh->vertices.count || bi >= mesh->vertices.count) continue;
                int x, y, bx, by;
                if (project(ufbx_transform_position(&node->geometry_to_world, mesh->vertices.data[ai]), center, scale, h, v, &x, &y)
                    && project(ufbx_transform_position(&node->geometry_to_world, mesh->vertices.data[bi]), center, scale, h, v, &bx, &by))
                    segment(pixels, x, y, bx, by);
            }
        }
    }
    for (size_t i = 0; i < sizeof(pixels); ++i) {
        hex[2*i] = digits[pixels[i] >> 4]; hex[2*i+1] = digits[pixels[i] & 15];
    }
    putchar('"'); fwrite(hex, 1, sizeof(hex), stdout); putchar('"');
}

static int refuse(const char *code)
{
    printf("{\"ok\":false,\"code\":\"%s\"}\n", code);
    return 0;
}

int main(int argc, char **argv)
{
    if (argc != 8) return refuse("fbx_options_invalid");
#ifdef _WIN32
    _setmode(_fileno(stdin), _O_BINARY);
#endif
    const char *section = argv[1];
    const size_t offset = strtoul(argv[2], NULL, 10), limit = strtoul(argv[3], NULL, 10);
    const int visual = strcmp(argv[4], "preview") == 0;
    const uint32_t selected = (uint32_t)strtoul(argv[5], NULL, 10), anim_id = (uint32_t)strtoul(argv[6], NULL, 10);
    const double time = strtod(argv[7], NULL);
    if (!limit || limit > 64 || offset > 1000000 || !isfinite(time)) return refuse("fbx_options_invalid");
    unsigned char *data = malloc(MAX_SOURCE + 1u);
    if (!data) return refuse("fbx_budget_exceeded");
    const size_t size = fread(data, 1, MAX_SOURCE + 1u, stdin);
    if (ferror(stdin) || !size || size > MAX_SOURCE) { free(data); return refuse("fbx_source_invalid"); }
    ufbx_load_opts options = {0};
    options.file_format = UFBX_FILE_FORMAT_FBX;
    options.load_external_files = false;
    options.ignore_embedded = true;
    options.temp_allocator.memory_limit = 256u * 1024u * 1024u;
    options.result_allocator.memory_limit = 256u * 1024u * 1024u;
    options.node_depth_limit = 256;
    ufbx_scene *scene = ufbx_load_memory(data, size, &options, NULL);
    free(data);
    if (!scene) return refuse("fbx_parse_failed");
    const ufbx_anim_stack *animation = NULL;
    if (anim_id) for (size_t i = 0; i < scene->anim_stacks.count; ++i)
        if (scene->anim_stacks.data[i]->element_id == anim_id) animation = scene->anim_stacks.data[i];
    if (anim_id && (!animation || time < animation->time_begin || time > animation->time_end)) {
        ufbx_free_scene(scene);
        return refuse("fbx_animation_range");
    }
    const int nodes = strcmp(section, "nodes") == 0, animations = strcmp(section, "animations") == 0,
        textures = strcmp(section, "textures") == 0;
    const size_t total = nodes ? scene->nodes.count : animations ? scene->anim_stacks.count :
        textures ? scene->textures.count : scene->materials.count;
    const size_t end = offset + limit < total ? offset + limit : total;
    printf("{\"ok\":true,\"fbxVersion\":%u,\"axisUp\":\"%s\",\"axisFront\":\"%s\",\"axisRight\":\"%s\",\"unitMeters\":",
        scene->metadata.version, axis(scene->settings.axes.up), axis(scene->settings.axes.front), axis(scene->settings.axes.right));
    number(scene->settings.unit_meters);
    fputs(",\"animationFps\":", stdout); number(scene->settings.frames_per_second);
    printf(",\"counts\":{\"nodes\":%zu,\"meshes\":%zu,\"bones\":%zu,\"materials\":%zu,\"textures\":%zu,\"animations\":%zu},\"total\":%zu",
        scene->nodes.count, scene->meshes.count, scene->bones.count, scene->materials.count,
        scene->textures.count, scene->anim_stacks.count, total);
    if (end < total) printf(",\"nextOffset\":%zu", end);
    fputs(",\"rows\":[", stdout);
    for (size_t i = offset; i < end; ++i) {
        if (i > offset) putchar(',');
        if (nodes) node_row(scene->nodes.data[i], animation, time);
        else if (animations) {
            const ufbx_anim_stack *row = scene->anim_stacks.data[i];
            printf("{\"id\":%u,\"name\":", row->element_id); string(row->name);
            fputs(",\"startSeconds\":", stdout); number(row->time_begin);
            fputs(",\"endSeconds\":", stdout); number(row->time_end); putchar('}');
        } else if (textures) {
            const ufbx_texture *row = scene->textures.data[i];
            printf("{\"id\":%u,\"name\":", row->element_id); string(row->name);
            printf(",\"type\":%u,\"hasFileReference\":%s", (unsigned)row->type, row->has_file ? "true" : "false");
            const ufbx_string reference = row->relative_filename.length ? row->relative_filename : row->filename;
            if (reference.length) {
                size_t first = 0;
                for (size_t j = 0; j < reference.length; ++j)
                    if (reference.data[j] == '/' || reference.data[j] == '\\') first = j + 1;
                fputs(",\"referenceName\":", stdout);
                string((ufbx_string){ reference.data + first, reference.length - first });
            }
            putchar('}');
        } else {
            const ufbx_material *row = scene->materials.data[i];
            printf("{\"id\":%u,\"name\":", row->element_id); string(row->name); putchar('}');
        }
    }
    putchar(']');
    double lo[3], hi[3];
    const size_t count = collect(scene, selected, lo, hi);
    if (count) {
        printf(",\"boundsSampleCount\":%zu,\"boundsMayBePartial\":%s,\"bounds\":{\"min\":", count, count == MAX_POINTS ? "true" : "false");
        vector(lo[0], lo[1], lo[2]); fputs(",\"max\":", stdout); vector(hi[0], hi[1], hi[2]); putchar('}');
        if (visual) {
            fputs(",\"previews\":[", stdout);
            preview(scene, selected, lo, hi, 0, 1); putchar(',');
            preview(scene, selected, lo, hi, 0, 2); putchar(',');
            preview(scene, selected, lo, hi, 2, 1); putchar(']');
        }
    }
    ufbx_free_scene(scene);
    fputs("}\n", stdout);
    return 0;
}
