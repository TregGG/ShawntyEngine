
#pragma once
#include<glm/glm.hpp>

class Camera
{
public:
    Camera();
    ~Camera()=default;
    Camera(float viewWidth, float viewHeight);

    //position functions
    void SetCameraPosition(float x,float y);
    const glm::vec2& GetCameraPosition() const;

    //ViewSize functions;
    void SetViewSize(float width,float height);
    const glm::vec2& GetViewSize() const;

    const glm::mat4& GetViewProjection() const;

    void SetScale(float scale);
    float GetScale() const ;

    // Render-only screen shake offset & roll (does not alter logical GetCameraPosition())
    void SetShakeOffset(const glm::vec2& offset, float rotationRad = 0.0f);
    const glm::vec2& GetShakeOffset() const { return m_ShakeOffset; }
    float GetShakeRotation() const { return m_ShakeRotation; }
    glm::vec2 GetRenderPosition() const { return m_Position + m_ShakeOffset; }

    // Frustum retrieval
private:
    void RecalculateMatrix();

private:
    float m_Scale = 1.0f;
    glm::vec2 m_Position{0.0f, 0.0f};
    glm::vec2 m_ShakeOffset{0.0f, 0.0f};
    float m_ShakeRotation = 0.0f;

    glm::vec2 m_ViewSize{17.78f, 10.0f};

    glm::mat4 m_ViewProjectionMatrix = glm::mat4(1.0f);

};
