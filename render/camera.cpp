#include "camera.h"
#include<glm/gtc/matrix_transform.hpp>
 Camera::Camera()
{

    RecalculateMatrix();
}



 Camera::Camera(float viewWidth, float viewHeight)
{
    m_ViewSize= glm::vec2(viewWidth,viewHeight);
    RecalculateMatrix();
}


void Camera::SetCameraPosition(float x, float y)
{
    m_Position=glm::vec2(x,y);
    RecalculateMatrix();
}

const glm::vec2& Camera::GetCameraPosition() const
{
    return m_Position;
}

void Camera::SetViewSize(float width, float height)
{
    m_ViewSize=glm::vec2(width,height);
    RecalculateMatrix();
}

const glm::vec2& Camera::GetViewSize() const
{
    return m_ViewSize;
}

const glm::mat4& Camera::GetViewProjection() const
{
    return m_ViewProjectionMatrix;
}

void Camera::RecalculateMatrix()
{
     glm::mat4 projection = glm::ortho(
        -m_ViewSize.x * 0.5f,
         m_ViewSize.x  * 0.5f,
        -m_ViewSize.y * 0.5f,
         m_ViewSize.y * 0.5f,
        -1.0f,
         1.0f
    );

    // View matrix (logical camera position + render-only shake offset & roll)
    glm::mat4 view(1.0f);
    if (m_ShakeRotation != 0.0f) {
        view = glm::rotate(view, -m_ShakeRotation, glm::vec3(0.0f, 0.0f, 1.0f));
    }
    view = glm::translate(view, glm::vec3(-(m_Position + m_ShakeOffset), 0.0f));

    m_ViewProjectionMatrix = projection * view;
}


float Camera::GetScale() const
{
    return m_Scale;
}

void Camera::SetScale(float scale)
{
    if (scale <= 0.05f) scale = 0.05f;
    m_Scale = scale;
    const float aspect = (m_ViewSize.y > 0.001f) ? (m_ViewSize.x / m_ViewSize.y) : (16.0f / 9.0f);
    const float viewHeight = 10.0f * m_Scale;
    m_ViewSize = glm::vec2(viewHeight * aspect, viewHeight);
    RecalculateMatrix();
}

void Camera::SetShakeOffset(const glm::vec2& offset, float rotationRad)
{
    if (m_ShakeOffset == offset && m_ShakeRotation == rotationRad) return;
    m_ShakeOffset = offset;
    m_ShakeRotation = rotationRad;
    RecalculateMatrix();
}
