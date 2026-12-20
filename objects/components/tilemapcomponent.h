#pragma once

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <string>
#include <vector>
#include <glm/glm.hpp>
#include "components.h"
#include "collidercomponent.h"

struct SpriteSheetAsset;

struct TilemapComponent {
    struct MergedRect {
        glm::vec2 center{0.0f, 0.0f}; // Local offset from Transform.position
        glm::vec2 size{1.0f, 1.0f};   // World-unit width & height
    };

    bool enabled = true;
    std::string objectId;
    const SpriteSheetAsset* spriteSheet = nullptr;
    Layer layer = Layer::Background;
    float tileSize = 1.0f;
    int width = 24;
    int height = 12;
    std::vector<int> tiles; // Flat row-major (row * width + col), -1 = empty, >=0 = frameIndex
    bool generateColliders = true;
    uint8_t physicsLayer = 1; // Default 1 = Ground
    uint32_t layerMask = 0xFFFFFFFFu;
    int sortOrder = -5;

    mutable std::vector<MergedRect> mergedColliders;
    mutable bool collidersDirty = true;

    void Resize(int newWidth, int newHeight) {
        newWidth = std::clamp(newWidth, 1, 256);
        newHeight = std::clamp(newHeight, 1, 256);
        std::vector<int> next(static_cast<size_t>(newWidth) * static_cast<size_t>(newHeight), -1);
        const int copyW = std::min(width, newWidth);
        const int copyH = std::min(height, newHeight);
        if (!tiles.empty() && width > 0 && height > 0) {
            for (int r = 0; r < copyH; ++r) {
                for (int c = 0; c < copyW; ++c) {
                    const size_t srcIdx = static_cast<size_t>(r) * static_cast<size_t>(width) + static_cast<size_t>(c);
                    if (srcIdx < tiles.size()) {
                        next[static_cast<size_t>(r) * static_cast<size_t>(newWidth) + static_cast<size_t>(c)] = tiles[srcIdx];
                    }
                }
            }
        }
        width = newWidth;
        height = newHeight;
        tiles = std::move(next);
        collidersDirty = true;
    }

    void EnsureStorage() {
        width = std::clamp(width, 1, 256);
        height = std::clamp(height, 1, 256);
        const size_t expected = static_cast<size_t>(width) * static_cast<size_t>(height);
        if (tiles.size() != expected) {
            tiles.resize(expected, -1);
            collidersDirty = true;
        }
    }

    int GetTile(int col, int row) const {
        if (col < 0 || row < 0 || col >= width || row >= height) return -1;
        const size_t idx = static_cast<size_t>(row) * static_cast<size_t>(width) + static_cast<size_t>(col);
        return idx < tiles.size() ? tiles[idx] : -1;
    }

    void SetTile(int col, int row, int tileId) {
        EnsureStorage();
        if (col < 0 || row < 0 || col >= width || row >= height) return;
        const size_t idx = static_cast<size_t>(row) * static_cast<size_t>(width) + static_cast<size_t>(col);
        const int clamped = tileId < 0 ? -1 : tileId;
        if (tiles[idx] != clamped) {
            tiles[idx] = clamped;
            collidersDirty = true;
        }
    }

    void FillRect(int col, int row, int w, int h, int tileId) {
        EnsureStorage();
        const int c0 = std::max(0, col);
        const int r0 = std::max(0, row);
        const int c1 = std::min(width, col + std::max(0, w));
        const int r1 = std::min(height, row + std::max(0, h));
        const int clamped = tileId < 0 ? -1 : tileId;
        for (int r = r0; r < r1; ++r) {
            for (int c = c0; c < c1; ++c) {
                tiles[static_cast<size_t>(r) * static_cast<size_t>(width) + static_cast<size_t>(c)] = clamped;
            }
        }
        collidersDirty = true;
    }

    void Clear() {
        EnsureStorage();
        std::fill(tiles.begin(), tiles.end(), -1);
        collidersDirty = true;
    }

    glm::ivec2 WorldToCell(const glm::vec2& worldPos, const glm::vec2& origin) const {
        const float ts = std::max(0.05f, tileSize);
        const glm::vec2 local = worldPos - origin;
        return {
            static_cast<int>(std::floor(local.x / ts)),
            static_cast<int>(std::floor(local.y / ts))
        };
    }

    glm::vec2 CellToWorld(int col, int row, const glm::vec2& origin) const {
        const float ts = std::max(0.05f, tileSize);
        return {
            origin.x + (static_cast<float>(col) + 0.5f) * ts,
            origin.y + (static_cast<float>(row) + 0.5f) * ts
        };
    }

    // Greedy 2D rectangle merging: reduces adjacent solid tiles into minimal seam-free AABBs
    void RebuildMergedColliders() const {
        if (!collidersDirty) return;
        collidersDirty = false;
        mergedColliders.clear();
        if (!enabled || !generateColliders || width <= 0 || height <= 0 || tiles.empty()) return;

        const float ts = std::clamp(tileSize, 0.05f, 16.0f);
        const size_t total = static_cast<size_t>(width) * static_cast<size_t>(height);
        std::vector<uint8_t> visited(total, 0);

        auto isSolidUnvisited = [&](int c, int r) -> bool {
            const size_t idx = static_cast<size_t>(r) * static_cast<size_t>(width) + static_cast<size_t>(c);
            return idx < tiles.size() && tiles[idx] >= 0 && !visited[idx];
        };

        for (int r = 0; r < height; ++r) {
            for (int c = 0; c < width; ++c) {
                if (!isSolidUnvisited(c, r)) continue;

                // 1. Expand right as far as possible
                int rectW = 1;
                while (c + rectW < width && isSolidUnvisited(c + rectW, r)) {
                    ++rectW;
                }

                // 2. Expand up as far as full row span [c .. c + rectW - 1] stays solid & unvisited
                int rectH = 1;
                while (r + rectH < height) {
                    bool rowSolid = true;
                    for (int dc = 0; dc < rectW; ++dc) {
                        if (!isSolidUnvisited(c + dc, r + rectH)) {
                            rowSolid = false;
                            break;
                        }
                    }
                    if (!rowSolid) break;
                    ++rectH;
                }

                // 3. Mark visited and emit single merged AABB
                for (int dr = 0; dr < rectH; ++dr) {
                    for (int dc = 0; dc < rectW; ++dc) {
                        visited[static_cast<size_t>(r + dr) * static_cast<size_t>(width) + static_cast<size_t>(c + dc)] = 1;
                    }
                }
                MergedRect rect;
                rect.size = { static_cast<float>(rectW) * ts, static_cast<float>(rectH) * ts };
                rect.center = { (static_cast<float>(c) + static_cast<float>(rectW) * 0.5f) * ts,
                                (static_cast<float>(r) + static_cast<float>(rectH) * 0.5f) * ts };
                mergedColliders.push_back(rect);
            }
        }
    }

    static ColliderComponent::AABB RectToWorldAABB(const MergedRect& rect, const glm::vec2& origin) {
        const float cx = origin.x + rect.center.x;
        const float cy = origin.y + rect.center.y;
        const float hx = rect.size.x * 0.5f;
        const float hy = rect.size.y * 0.5f;
        return { cx - hx, cy - hy, cx + hx, cy + hy };
    }
};
