  let WebXRManager = class extends EventDispatcher {
    /**
     * Constructs a new WebGL renderer.
     *
     * @param {WebGLRenderer} renderer - The renderer.
     * @param {WebGL2RenderingContext} gl - The rendering context.
     */
    constructor(renderer2, gl) {
      super();
      const scope = this;
      let session = null;
      let framebufferScaleFactor = 1;
      let referenceSpace = null;
      let referenceSpaceType = "local-floor";
      let foveation = 1;
      let customReferenceSpace = null;
      let pose = null;
      let glBinding = null;
      let glProjLayer = null;
      let glBaseLayer = null;
      let xrFrame = null;
      const supportsGlBinding = typeof XRWebGLBinding !== "undefined";
      const depthSensing = new WebXRDepthSensing();
      const cameraAccessTextures = {};
      const attributes = gl.getContextAttributes();
      let initialRenderTarget = null;
      let newRenderTarget = null;
      const controllers = [];
      const controllerInputSources = [];
      const currentSize = new Vector2();
      let currentPixelRatio = null;
      let currentCameraSettings = null;
      const cameraL = new PerspectiveCamera();
      cameraL.viewport = new Vector4();
      const cameraR = new PerspectiveCamera();
      cameraR.viewport = new Vector4();
      const cameras = [cameraL, cameraR];
      const cameraXR = new ArrayCamera();
      let _currentDepthNear = null;
      let _currentDepthFar = null;
      this.cameraAutoUpdate = true;
      this.enabled = false;
      this.isPresenting = false;
      this.getController = function(index) {
        let controller = controllers[index];
        if (controller === void 0) {
          controller = new WebXRController();
          controllers[index] = controller;
        }
        return controller.getTargetRaySpace();
      };
      this.getControllerGrip = function(index) {
        let controller = controllers[index];
        if (controller === void 0) {
          controller = new WebXRController();
          controllers[index] = controller;
        }
        return controller.getGripSpace();
      };
      this.getHand = function(index) {
        let controller = controllers[index];
        if (controller === void 0) {
          controller = new WebXRController();
          controllers[index] = controller;
        }
        return controller.getHandSpace();
      };
      function onSessionEvent(event) {
        const controllerIndex = controllerInputSources.indexOf(event.inputSource);
        if (controllerIndex === -1) {
          return;
        }
        const controller = controllers[controllerIndex];
        if (controller !== void 0) {
          controller.update(event.inputSource, event.frame, customReferenceSpace || referenceSpace);
          controller.dispatchEvent({ type: event.type, data: event.inputSource });
        }
      }
      function onSessionEnd() {
        session.removeEventListener("select", onSessionEvent);
        session.removeEventListener("selectstart", onSessionEvent);
        session.removeEventListener("selectend", onSessionEvent);
        session.removeEventListener("squeeze", onSessionEvent);
        session.removeEventListener("squeezestart", onSessionEvent);
        session.removeEventListener("squeezeend", onSessionEvent);
        session.removeEventListener("end", onSessionEnd);
        session.removeEventListener("inputsourceschange", onInputSourcesChange);
        for (let i = 0; i < controllers.length; i++) {
          const inputSource = controllerInputSources[i];
          if (inputSource === null) continue;
          controllerInputSources[i] = null;
          controllers[i].disconnect(inputSource);
        }
        _currentDepthNear = null;
        _currentDepthFar = null;
        depthSensing.reset();
        for (const key in cameraAccessTextures) {
          delete cameraAccessTextures[key];
        }
        renderer2.setRenderTarget(initialRenderTarget);
        glBaseLayer = null;
        glProjLayer = null;
        glBinding = null;
        session = null;
        newRenderTarget = null;
        animation.stop();
        scope.isPresenting = false;
        renderer2.setPixelRatio(currentPixelRatio);
        renderer2.setSize(currentSize.width, currentSize.height, false);
        if (currentCameraSettings !== null) {
          const camera2 = currentCameraSettings.camera;
          camera2.fov = currentCameraSettings.fov;
          camera2.zoom = currentCameraSettings.zoom;
          camera2.updateProjectionMatrix();
          currentCameraSettings = null;
        }
        scope.dispatchEvent({ type: "sessionend" });
      }
      this.setFramebufferScaleFactor = function(value) {
        framebufferScaleFactor = value;
        if (scope.isPresenting === true) {
          warn("WebXRManager: Cannot change framebuffer scale while presenting.");
        }
      };
      this.setReferenceSpaceType = function(value) {
        referenceSpaceType = value;
        if (scope.isPresenting === true) {
          warn("WebXRManager: Cannot change reference space type while presenting.");
        }
      };
      this.getReferenceSpace = function() {
        return customReferenceSpace || referenceSpace;
      };
      this.setReferenceSpace = function(space) {
        customReferenceSpace = space;
      };
      this.getBaseLayer = function() {
        return glProjLayer !== null ? glProjLayer : glBaseLayer;
      };
      this.getBinding = function() {
        if (glBinding === null && supportsGlBinding) {
          glBinding = new XRWebGLBinding(session, gl);
        }
        return glBinding;
      };
      this.getFrame = function() {
        return xrFrame;
      };
      this.getSession = function() {
        return session;
      };
      this.setSession = async function(value) {
        session = value;
        if (session !== null) {
          initialRenderTarget = renderer2.getRenderTarget();
          session.addEventListener("select", onSessionEvent);
          session.addEventListener("selectstart", onSessionEvent);
          session.addEventListener("selectend", onSessionEvent);
          session.addEventListener("squeeze", onSessionEvent);
          session.addEventListener("squeezestart", onSessionEvent);
          session.addEventListener("squeezeend", onSessionEvent);
          session.addEventListener("end", onSessionEnd);
          session.addEventListener("inputsourceschange", onInputSourcesChange);
          if (attributes.xrCompatible !== true) {
            await gl.makeXRCompatible();
          }
          currentPixelRatio = renderer2.getPixelRatio();
          renderer2.getSize(currentSize);
          const supportsLayers = supportsGlBinding && "createProjectionLayer" in XRWebGLBinding.prototype;
          if (!supportsLayers) {
            const layerInit = {
              antialias: attributes.antialias,
              alpha: true,
              depth: attributes.depth,
              stencil: attributes.stencil,
              framebufferScaleFactor
            };
            glBaseLayer = new XRWebGLLayer(session, gl, layerInit);
            session.updateRenderState({ baseLayer: glBaseLayer });
            renderer2.setPixelRatio(1);
            renderer2.setSize(glBaseLayer.framebufferWidth, glBaseLayer.framebufferHeight, false);
            newRenderTarget = new WebGLRenderTarget(
              glBaseLayer.framebufferWidth,
              glBaseLayer.framebufferHeight,
              {
                format: RGBAFormat,
                type: UnsignedByteType,
                colorSpace: renderer2.outputColorSpace,
                stencilBuffer: attributes.stencil,
                resolveDepthBuffer: glBaseLayer.ignoreDepthValues === false,
                resolveStencilBuffer: glBaseLayer.ignoreDepthValues === false,
                storeMultisampledDepthBuffer: glBaseLayer.ignoreDepthValues === false,
                storeMultisampledStencilBuffer: glBaseLayer.ignoreDepthValues === false
              }
            );
          } else {
            let depthFormat = null;
            let depthType = null;
            let glDepthFormat = null;
            if (attributes.depth) {
              glDepthFormat = attributes.stencil ? gl.DEPTH24_STENCIL8 : gl.DEPTH_COMPONENT24;
              depthFormat = attributes.stencil ? DepthStencilFormat : DepthFormat;
              depthType = attributes.stencil ? UnsignedInt248Type : UnsignedIntType;
            }
            const projectionlayerInit = {
              colorFormat: gl.RGBA8,
              depthFormat: glDepthFormat,
              scaleFactor: framebufferScaleFactor
            };
            glBinding = this.getBinding();
            glProjLayer = glBinding.createProjectionLayer(projectionlayerInit);
            session.updateRenderState({ layers: [glProjLayer] });
            renderer2.setPixelRatio(1);
            renderer2.setSize(glProjLayer.textureWidth, glProjLayer.textureHeight, false);
            newRenderTarget = new WebGLRenderTarget(
              glProjLayer.textureWidth,
              glProjLayer.textureHeight,
              {
                format: RGBAFormat,
                type: UnsignedByteType,
                depthTexture: new DepthTexture(glProjLayer.textureWidth, glProjLayer.textureHeight, depthType, void 0, void 0, void 0, void 0, void 0, void 0, depthFormat),
                stencilBuffer: attributes.stencil,
                colorSpace: renderer2.outputColorSpace,
                samples: attributes.antialias ? 4 : 0,
                resolveDepthBuffer: glProjLayer.ignoreDepthValues === false,
                resolveStencilBuffer: glProjLayer.ignoreDepthValues === false,
                storeMultisampledDepthBuffer: glProjLayer.ignoreDepthValues === false,
                storeMultisampledStencilBuffer: glProjLayer.ignoreDepthValues === false
              }
            );
          }
          newRenderTarget.isXRRenderTarget = true;
          this.setFoveation(foveation);
          customReferenceSpace = null;
          referenceSpace = await session.requestReferenceSpace(referenceSpaceType);
          animation.setContext(session);
          animation.start();
          scope.isPresenting = true;
          scope.dispatchEvent({ type: "sessionstart" });
        }
      };
      this.getEnvironmentBlendMode = function() {
        if (session !== null) {
          return session.environmentBlendMode;
        }
      };
      this.getDepthTexture = function() {
        return depthSensing.getDepthTexture();
      };
      function onInputSourcesChange(event) {
        for (let i = 0; i < event.removed.length; i++) {
          const inputSource = event.removed[i];
          const index = controllerInputSources.indexOf(inputSource);
          if (index >= 0) {
            controllerInputSources[index] = null;
            controllers[index].disconnect(inputSource);
          }
        }
        for (let i = 0; i < event.added.length; i++) {
          const inputSource = event.added[i];
          let controllerIndex = controllerInputSources.indexOf(inputSource);
          if (controllerIndex === -1) {
            for (let i2 = 0; i2 < controllers.length; i2++) {
              if (i2 >= controllerInputSources.length) {
                controllerInputSources.push(inputSource);
                controllerIndex = i2;
                break;
              } else if (controllerInputSources[i2] === null) {
                controllerInputSources[i2] = inputSource;
                controllerIndex = i2;
                break;
              }
            }
            if (controllerIndex === -1) break;
          }
          const controller = controllers[controllerIndex];
          if (controller) {
            controller.connect(inputSource);
          }
        }
      }
      function updateCamera(camera2, parent) {
        if (parent === null) {
          camera2.matrixWorld.copy(camera2.matrix);
        } else {
          camera2.matrixWorld.multiplyMatrices(parent.matrixWorld, camera2.matrix);
        }
        camera2.matrixWorldInverse.copy(camera2.matrixWorld).invert();
      }
      this.updateCamera = function(camera2) {
        if (session === null) return;
        let depthNear = camera2.near;
        let depthFar = camera2.far;
        if (depthSensing.texture !== null) {
          if (depthSensing.depthNear > 0) depthNear = depthSensing.depthNear;
          if (depthSensing.depthFar > 0) depthFar = depthSensing.depthFar;
        }
        cameraXR.near = cameraR.near = cameraL.near = depthNear;
        cameraXR.far = cameraR.far = cameraL.far = depthFar;
        if (_currentDepthNear !== cameraXR.near || _currentDepthFar !== cameraXR.far) {
          session.updateRenderState({
            depthNear: cameraXR.near,
            depthFar: cameraXR.far
          });
          _currentDepthNear = cameraXR.near;
          _currentDepthFar = cameraXR.far;
        }
        cameraXR.layers.mask = camera2.layers.mask | 6;
        cameraL.layers.mask = cameraXR.layers.mask & -5;
        cameraR.layers.mask = cameraXR.layers.mask & -3;
        const parent = camera2.parent;
        const cameras2 = cameraXR.cameras;
        updateCamera(cameraXR, parent);
        for (let i = 0; i < cameras2.length; i++) {
          updateCamera(cameras2[i], parent);
        }
        cameraXR.projectionMatrix.copy(cameraL.projectionMatrix);
        cameraXR.projectionMatrixInverse.copy(cameraL.projectionMatrixInverse);
        if (currentCameraSettings === null && camera2.isPerspectiveCamera) {
          currentCameraSettings = { camera: camera2, fov: camera2.fov, zoom: camera2.zoom };
        }
        updateUserCamera(camera2, cameraXR, parent);
      };
      function updateUserCamera(camera2, cameraXR2, parent) {
        if (parent === null) {
          camera2.matrix.copy(cameraXR2.matrixWorld);
        } else {
          camera2.matrix.copy(parent.matrixWorld);
          camera2.matrix.invert();
          camera2.matrix.multiply(cameraXR2.matrixWorld);
        }
        camera2.matrix.decompose(camera2.position, camera2.quaternion, camera2.scale);
        camera2.updateMatrixWorld(true);
        camera2.projectionMatrix.copy(cameraXR2.projectionMatrix);
        camera2.projectionMatrixInverse.copy(cameraXR2.projectionMatrixInverse);
        if (camera2.isPerspectiveCamera) {
          camera2.fov = RAD2DEG * 2 * Math.atan(1 / camera2.projectionMatrix.elements[5]);
          camera2.zoom = 1;
        }
      }
      this.getCamera = function() {
        return cameraXR;
      };
      this.getFoveation = function() {
        if (glProjLayer === null && glBaseLayer === null) {
          return void 0;
        }
        return foveation;
      };
      this.setFoveation = function(value) {
        foveation = value;
        if (glProjLayer !== null) {
          glProjLayer.fixedFoveation = value;
        }
        if (glBaseLayer !== null && glBaseLayer.fixedFoveation !== void 0) {
          glBaseLayer.fixedFoveation = value;
        }
      };
      this.hasDepthSensing = function() {
        return depthSensing.texture !== null;
      };
      this.getDepthSensingMesh = function() {
        return depthSensing.getMesh(cameraXR);
      };
      this.getCameraTexture = function(xrCamera) {
        return cameraAccessTextures[xrCamera];
      };
      let onAnimationFrameCallback = null;
      function onAnimationFrame(time, frame2) {
        pose = frame2.getViewerPose(customReferenceSpace || referenceSpace);
        xrFrame = frame2;
        if (pose !== null) {
          const views = pose.views;
          if (glBaseLayer !== null) {
            renderer2.setRenderTargetFramebuffer(newRenderTarget, glBaseLayer.framebuffer);
            renderer2.setRenderTarget(newRenderTarget);
          }
          let cameraXRNeedsUpdate = false;
          if (views.length !== cameraXR.cameras.length) {
            cameraXR.cameras.length = 0;
            cameraXRNeedsUpdate = true;
          }
          for (let i = 0; i < views.length; i++) {
            const view = views[i];
            let viewport = null;
            if (glBaseLayer !== null) {
              viewport = glBaseLayer.getViewport(view);
            } else {
              const glSubImage = glBinding.getViewSubImage(glProjLayer, view);
              viewport = glSubImage.viewport;
              if (i === 0) {
                renderer2.setRenderTargetTextures(
                  newRenderTarget,
                  glSubImage.colorTexture,
                  glSubImage.depthStencilTexture
                );
                renderer2.setRenderTarget(newRenderTarget);
              }
            }
            let camera2 = cameras[i];
            if (camera2 === void 0) {
              camera2 = new PerspectiveCamera();
              camera2.layers.enable(i);
              camera2.viewport = new Vector4();
              cameras[i] = camera2;
            }
            camera2.matrix.fromArray(view.transform.matrix);
            camera2.matrix.decompose(camera2.position, camera2.quaternion, camera2.scale);
            camera2.projectionMatrix.fromArray(view.projectionMatrix);
            camera2.projectionMatrixInverse.copy(camera2.projectionMatrix).invert();
            camera2.viewport.set(viewport.x, viewport.y, viewport.width, viewport.height);
            if (i === 0) {
              cameraXR.matrix.copy(camera2.matrix);
              cameraXR.matrix.decompose(cameraXR.position, cameraXR.quaternion, cameraXR.scale);
            }
            if (cameraXRNeedsUpdate === true) {
              cameraXR.cameras.push(camera2);
            }
          }
          const enabledFeatures = session.enabledFeatures;
          const gpuDepthSensingEnabled = enabledFeatures && enabledFeatures.includes("depth-sensing") && session.depthUsage == "gpu-optimized";
          if (gpuDepthSensingEnabled && supportsGlBinding) {
            glBinding = scope.getBinding();
            const depthData = glBinding.getDepthInformation(views[0]);
            if (depthData && depthData.isValid && depthData.texture) {
              depthSensing.init(depthData, session.renderState);
            }
          }
          const cameraAccessEnabled = enabledFeatures && enabledFeatures.includes("camera-access");
          if (cameraAccessEnabled && supportsGlBinding) {
            renderer2.state.unbindTexture();
            glBinding = scope.getBinding();
            for (let i = 0; i < views.length; i++) {
              const camera2 = views[i].camera;
              if (camera2) {
                let cameraTex = cameraAccessTextures[camera2];
                if (!cameraTex) {
                  cameraTex = new ExternalTexture();
                  cameraAccessTextures[camera2] = cameraTex;
                }
                const glTexture = glBinding.getCameraImage(camera2);
                cameraTex.sourceTexture = glTexture;
              }
            }
          }
        }
        for (let i = 0; i < controllers.length; i++) {
          const inputSource = controllerInputSources[i];
          const controller = controllers[i];
          if (inputSource !== null && controller !== void 0) {
            controller.update(inputSource, frame2, customReferenceSpace || referenceSpace);
          }
        }
        if (onAnimationFrameCallback) onAnimationFrameCallback(time, frame2);
        if (frame2.detectedPlanes) {
          scope.dispatchEvent({ type: "planesdetected", data: frame2 });
        }
        xrFrame = null;
      }
      const animation = new WebGLAnimation();
      animation.setAnimationLoop(onAnimationFrame);
      this.setAnimationLoop = function(callback) {
        onAnimationFrameCallback = callback;
      };
      this.dispose = function() {
      };
    }
  };
  let _m12 = /* @__PURE__ */ new Matrix4();
  let _m = /* @__PURE__ */ new Matrix3();
  _m.set(-1, 0, 0, 0, 1, 0, 0, 0, 1);
  let WebGLMaterials = function WebGLMaterials(renderer2, properties) {
    function refreshTransformUniform(map, uniform) {
      if (map.matrixAutoUpdate === true) {
        map.updateMatrix();
      }
      uniform.value.copy(map.matrix);
    }
    function refreshFogUniforms(uniforms, fog) {
      fog.color.getRGB(uniforms.fogColor.value, getUnlitUniformColorSpace(renderer2));
      if (fog.isFog) {
        uniforms.fogNear.value = fog.near;
        uniforms.fogFar.value = fog.far;
      } else if (fog.isFogExp2) {
        uniforms.fogDensity.value = fog.density;
      }
    }
    function refreshMaterialUniforms(uniforms, material, pixelRatio, height, transmissionRenderTarget) {
      if (material.isNodeMaterial) {
        material.uniformsNeedUpdate = false;
      } else if (material.isMeshBasicMaterial) {
        refreshUniformsCommon(uniforms, material);
      } else if (material.isMeshLambertMaterial) {
        refreshUniformsCommon(uniforms, material);
        if (material.envMap) {
          uniforms.envMapIntensity.value = material.envMapIntensity;
        }
      } else if (material.isMeshToonMaterial) {
        refreshUniformsCommon(uniforms, material);
        refreshUniformsToon(uniforms, material);
      } else if (material.isMeshPhongMaterial) {
        refreshUniformsCommon(uniforms, material);
        refreshUniformsPhong(uniforms, material);
        if (material.envMap) {
          uniforms.envMapIntensity.value = material.envMapIntensity;
        }
      } else if (material.isMeshStandardMaterial) {
        refreshUniformsCommon(uniforms, material);
        refreshUniformsStandard(uniforms, material);
        if (material.isMeshPhysicalMaterial) {
          refreshUniformsPhysical(uniforms, material, transmissionRenderTarget);
        }
      } else if (material.isMeshMatcapMaterial) {
        refreshUniformsCommon(uniforms, material);
        refreshUniformsMatcap(uniforms, material);
      } else if (material.isMeshDepthMaterial) {
        refreshUniformsCommon(uniforms, material);
      } else if (material.isMeshDistanceMaterial) {
        refreshUniformsCommon(uniforms, material);
        refreshUniformsDistance(uniforms, material);
      } else if (material.isMeshNormalMaterial) {
        refreshUniformsCommon(uniforms, material);
      } else if (material.isLineBasicMaterial) {
        refreshUniformsLine(uniforms, material);
        if (material.isLineDashedMaterial) {
          refreshUniformsDash(uniforms, material);
        }
      } else if (material.isPointsMaterial) {
        refreshUniformsPoints(uniforms, material, pixelRatio, height);
      } else if (material.isSpriteMaterial) {
        refreshUniformsSprites(uniforms, material);
      } else if (material.isShadowMaterial) {
        uniforms.color.value.copy(material.color);
        uniforms.opacity.value = material.opacity;
      } else if (material.isShaderMaterial) {
        material.uniformsNeedUpdate = false;
      }
    }
    function refreshUniformsCommon(uniforms, material) {
      uniforms.opacity.value = material.opacity;
      if (material.color) {
        uniforms.diffuse.value.copy(material.color);
      }
      if (material.emissive) {
        uniforms.emissive.value.copy(material.emissive).multiplyScalar(material.emissiveIntensity);
      }
      if (material.map) {
        uniforms.map.value = material.map;
        refreshTransformUniform(material.map, uniforms.mapTransform);
      }
      if (material.alphaMap) {
        uniforms.alphaMap.value = material.alphaMap;
        refreshTransformUniform(material.alphaMap, uniforms.alphaMapTransform);
      }
      if (material.bumpMap) {
        uniforms.bumpMap.value = material.bumpMap;
        refreshTransformUniform(material.bumpMap, uniforms.bumpMapTransform);
        uniforms.bumpScale.value = material.bumpScale;
        if (material.side === BackSide) {
          uniforms.bumpScale.value *= -1;
        }
      }
      if (material.normalMap) {
        uniforms.normalMap.value = material.normalMap;
        refreshTransformUniform(material.normalMap, uniforms.normalMapTransform);
        uniforms.normalScale.value.copy(material.normalScale);
        if (material.side === BackSide) {
          uniforms.normalScale.value.negate();
        }
      }
      if (material.displacementMap) {
        uniforms.displacementMap.value = material.displacementMap;
        refreshTransformUniform(material.displacementMap, uniforms.displacementMapTransform);
        uniforms.displacementScale.value = material.displacementScale;
        uniforms.displacementBias.value = material.displacementBias;
      }
      if (material.emissiveMap) {
        uniforms.emissiveMap.value = material.emissiveMap;
        refreshTransformUniform(material.emissiveMap, uniforms.emissiveMapTransform);
      }
      if (material.specularMap) {
        uniforms.specularMap.value = material.specularMap;
        refreshTransformUniform(material.specularMap, uniforms.specularMapTransform);
      }
      if (material.alphaTest > 0) {
        uniforms.alphaTest.value = material.alphaTest;
      }
      const materialProperties = properties.get(material);
      const envMap = materialProperties.envMap;
      const envMapRotation = materialProperties.envMapRotation;
      if (envMap) {
        uniforms.envMap.value = envMap;
        uniforms.envMapRotation.value.setFromMatrix4(_m12.makeRotationFromEuler(envMapRotation)).transpose();
        if (envMap.isCubeTexture && envMap.isRenderTargetTexture === false) {
          uniforms.envMapRotation.value.premultiply(_m);
        }
        uniforms.reflectivity.value = material.reflectivity;
        uniforms.ior.value = material.ior;
        uniforms.refractionRatio.value = material.refractionRatio;
      }
      if (material.lightMap) {
        uniforms.lightMap.value = material.lightMap;
        uniforms.lightMapIntensity.value = material.lightMapIntensity;
        refreshTransformUniform(material.lightMap, uniforms.lightMapTransform);
      }
      if (material.aoMap) {
        uniforms.aoMap.value = material.aoMap;
        uniforms.aoMapIntensity.value = material.aoMapIntensity;
        refreshTransformUniform(material.aoMap, uniforms.aoMapTransform);
      }
    }
    function refreshUniformsLine(uniforms, material) {
      uniforms.diffuse.value.copy(material.color);
      uniforms.opacity.value = material.opacity;
      if (material.map) {
        uniforms.map.value = material.map;
        refreshTransformUniform(material.map, uniforms.mapTransform);
      }
    }
    function refreshUniformsDash(uniforms, material) {
      uniforms.dashSize.value = material.dashSize;
      uniforms.totalSize.value = material.dashSize + material.gapSize;
      uniforms.scale.value = material.scale;
    }
    function refreshUniformsPoints(uniforms, material, pixelRatio, height) {
      uniforms.diffuse.value.copy(material.color);
      uniforms.opacity.value = material.opacity;
      uniforms.size.value = material.size * pixelRatio;
      uniforms.scale.value = height * 0.5;
      if (material.map) {
        uniforms.map.value = material.map;
        refreshTransformUniform(material.map, uniforms.uvTransform);
      }
      if (material.alphaMap) {
        uniforms.alphaMap.value = material.alphaMap;
        refreshTransformUniform(material.alphaMap, uniforms.alphaMapTransform);
      }
      if (material.alphaTest > 0) {
        uniforms.alphaTest.value = material.alphaTest;
      }
    }
    function refreshUniformsSprites(uniforms, material) {
      uniforms.diffuse.value.copy(material.color);
      uniforms.opacity.value = material.opacity;
      uniforms.rotation.value = material.rotation;
      if (material.map) {
        uniforms.map.value = material.map;
        refreshTransformUniform(material.map, uniforms.mapTransform);
      }
      if (material.alphaMap) {
        uniforms.alphaMap.value = material.alphaMap;
        refreshTransformUniform(material.alphaMap, uniforms.alphaMapTransform);
      }
      if (material.alphaTest > 0) {
        uniforms.alphaTest.value = material.alphaTest;
      }
    }
    function refreshUniformsPhong(uniforms, material) {
      uniforms.specular.value.copy(material.specular);
      uniforms.shininess.value = Math.max(material.shininess, 1e-4);
    }
    function refreshUniformsToon(uniforms, material) {
      if (material.gradientMap) {
        uniforms.gradientMap.value = material.gradientMap;
      }
    }
    function refreshUniformsStandard(uniforms, material) {
      uniforms.metalness.value = material.metalness;
      if (material.metalnessMap) {
        uniforms.metalnessMap.value = material.metalnessMap;
        refreshTransformUniform(material.metalnessMap, uniforms.metalnessMapTransform);
      }
      uniforms.roughness.value = material.roughness;
      if (material.roughnessMap) {
        uniforms.roughnessMap.value = material.roughnessMap;
        refreshTransformUniform(material.roughnessMap, uniforms.roughnessMapTransform);
      }
      if (material.envMap) {
        uniforms.envMapIntensity.value = material.envMapIntensity;
      }
    }
    function refreshUniformsPhysical(uniforms, material, transmissionRenderTarget) {
      uniforms.ior.value = material.ior;
      if (material.diffuseRoughness > 0) {
        uniforms.diffuseRoughness.value = material.diffuseRoughness;
        if (material.diffuseRoughnessMap) {
          uniforms.diffuseRoughnessMap.value = material.diffuseRoughnessMap;
          refreshTransformUniform(material.diffuseRoughnessMap, uniforms.diffuseRoughnessMapTransform);
        }
      }
      if (material.sheen > 0) {
        uniforms.sheenColor.value.copy(material.sheenColor).multiplyScalar(material.sheen);
        uniforms.sheenRoughness.value = material.sheenRoughness;
        if (material.sheenColorMap) {
          uniforms.sheenColorMap.value = material.sheenColorMap;
          refreshTransformUniform(material.sheenColorMap, uniforms.sheenColorMapTransform);
        }
        if (material.sheenRoughnessMap) {
          uniforms.sheenRoughnessMap.value = material.sheenRoughnessMap;
          refreshTransformUniform(material.sheenRoughnessMap, uniforms.sheenRoughnessMapTransform);
        }
      }
      if (material.clearcoat > 0) {
        uniforms.clearcoat.value = material.clearcoat;
        uniforms.clearcoatRoughness.value = material.clearcoatRoughness;
        if (material.clearcoatMap) {
          uniforms.clearcoatMap.value = material.clearcoatMap;
          refreshTransformUniform(material.clearcoatMap, uniforms.clearcoatMapTransform);
        }
        if (material.clearcoatRoughnessMap) {
          uniforms.clearcoatRoughnessMap.value = material.clearcoatRoughnessMap;
          refreshTransformUniform(material.clearcoatRoughnessMap, uniforms.clearcoatRoughnessMapTransform);
        }
        if (material.clearcoatNormalMap) {
          uniforms.clearcoatNormalMap.value = material.clearcoatNormalMap;
          refreshTransformUniform(material.clearcoatNormalMap, uniforms.clearcoatNormalMapTransform);
          uniforms.clearcoatNormalScale.value.copy(material.clearcoatNormalScale);
          if (material.side === BackSide) {
            uniforms.clearcoatNormalScale.value.negate();
          }
        }
      }
      if (material.dispersion > 0) {
        uniforms.dispersion.value = material.dispersion;
      }
      if (material.retroreflectivity > 0) {
        uniforms.retroreflectivity.value = material.retroreflectivity;
      }
      if (material.iridescence > 0) {
        uniforms.iridescence.value = material.iridescence;
        uniforms.iridescenceIOR.value = material.iridescenceIOR;
        uniforms.iridescenceThicknessMinimum.value = material.iridescenceThicknessMinimum;
        uniforms.iridescenceThicknessMaximum.value = material.iridescenceThicknessMaximum;
        if (material.iridescenceMap) {
          uniforms.iridescenceMap.value = material.iridescenceMap;
          refreshTransformUniform(material.iridescenceMap, uniforms.iridescenceMapTransform);
        }
        if (material.iridescenceThicknessMap) {
          uniforms.iridescenceThicknessMap.value = material.iridescenceThicknessMap;
          refreshTransformUniform(material.iridescenceThicknessMap, uniforms.iridescenceThicknessMapTransform);
        }
      }
      if (material.transmission > 0) {
        uniforms.transmission.value = material.transmission;
        uniforms.transmissionSamplerMap.value = transmissionRenderTarget.texture;
        uniforms.transmissionSamplerSize.value.set(transmissionRenderTarget.width, transmissionRenderTarget.height);
        if (material.transmissionMap) {
          uniforms.transmissionMap.value = material.transmissionMap;
          refreshTransformUniform(material.transmissionMap, uniforms.transmissionMapTransform);
        }
        uniforms.thickness.value = material.thickness;
        if (material.thicknessMap) {
          uniforms.thicknessMap.value = material.thicknessMap;
          refreshTransformUniform(material.thicknessMap, uniforms.thicknessMapTransform);
        }
        uniforms.attenuationDistance.value = material.attenuationDistance;
        uniforms.attenuationColor.value.copy(material.attenuationColor);
      }
      if (material.anisotropy > 0) {
        uniforms.anisotropyVector.value.set(material.anisotropy * Math.cos(material.anisotropyRotation), material.anisotropy * Math.sin(material.anisotropyRotation));
        if (material.anisotropyMap) {
          uniforms.anisotropyMap.value = material.anisotropyMap;
          refreshTransformUniform(material.anisotropyMap, uniforms.anisotropyMapTransform);
        }
      }
      uniforms.specularIntensity.value = material.specularIntensity;
      uniforms.specularColor.value.copy(material.specularColor);
      if (material.specularColorMap) {
        uniforms.specularColorMap.value = material.specularColorMap;
        refreshTransformUniform(material.specularColorMap, uniforms.specularColorMapTransform);
      }
      if (material.specularIntensityMap) {
        uniforms.specularIntensityMap.value = material.specularIntensityMap;
        refreshTransformUniform(material.specularIntensityMap, uniforms.specularIntensityMapTransform);
      }
    }
    function refreshUniformsMatcap(uniforms, material) {
      if (material.matcap) {
        uniforms.matcap.value = material.matcap;
      }
    }
    function refreshUniformsDistance(uniforms, material) {
      const light = properties.get(material).light;
      uniforms.referencePosition.value.setFromMatrixPosition(light.matrixWorld);
      uniforms.nearDistance.value = light.shadow.camera.near;
      uniforms.farDistance.value = light.shadow.camera.far;
    }
    return {
      refreshFogUniforms,
      refreshMaterialUniforms
    };
  };
  let WebGLUniformsGroups = function WebGLUniformsGroups(gl, info, capabilities, state2) {
    let buffers = {};
    let updateList = {};
    function bind(uniformsGroup, program) {
      const webglProgram = program.program;
      state2.uniformBlockBinding(uniformsGroup, webglProgram, buffers[uniformsGroup.id]);
    }
    function update(uniformsGroup, program) {
      let buffer = buffers[uniformsGroup.id];
      if (buffer === void 0) {
        prepareUniformsGroup(uniformsGroup);
        buffer = createBuffer(uniformsGroup);
        buffers[uniformsGroup.id] = buffer;
        uniformsGroup.addEventListener("dispose", onUniformsGroupsDispose);
      }
      const webglProgram = program.program;
      state2.updateUBOMapping(uniformsGroup, webglProgram);
      const frame2 = info.render.frame;
      if (updateList[uniformsGroup.id] !== frame2) {
        updateBufferData(uniformsGroup);
        updateList[uniformsGroup.id] = frame2;
      }
    }
    function createBuffer(uniformsGroup) {
      const buffer = gl.createBuffer();
      const size = uniformsGroup.__size;
      const usage = uniformsGroup.usage;
      gl.bindBuffer(gl.UNIFORM_BUFFER, buffer);
      gl.bufferData(gl.UNIFORM_BUFFER, size, usage);
      gl.bindBuffer(gl.UNIFORM_BUFFER, null);
      return buffer;
    }
    function updateBufferData(uniformsGroup) {
      const buffer = buffers[uniformsGroup.id];
      const uniforms = uniformsGroup.uniforms;
      const cache = uniformsGroup.__cache;
      gl.bindBuffer(gl.UNIFORM_BUFFER, buffer);
      for (let i = 0, il = uniforms.length; i < il; i++) {
        const uniformItem = uniforms[i];
        if (Array.isArray(uniformItem)) {
          for (let j = 0, jl = uniformItem.length; j < jl; j++) {
            updateUniform(uniformItem[j], i, j, cache);
          }
        } else {
          updateUniform(uniformItem, i, 0, cache);
        }
      }
      gl.bindBuffer(gl.UNIFORM_BUFFER, null);
    }
    function updateUniform(uniform, index, indexArray, cache) {
      if (hasUniformChanged(uniform, index, indexArray, cache) === true) {
        const offset = uniform.__offset;
        const value = uniform.value;
        if (Array.isArray(value)) {
          let arrayOffset = 0;
          for (let k = 0; k < value.length; k++) {
            const val = value[k];
            const info2 = getUniformSize(val, true);
            writeUniformValue(val, uniform.__data, arrayOffset);
            arrayOffset += info2.storage / Float32Array.BYTES_PER_ELEMENT;
          }
        } else {
          writeUniformValue(value, uniform.__data, 0);
        }
        gl.bufferSubData(gl.UNIFORM_BUFFER, offset, uniform.__data);
      }
    }
    function writeUniformValue(value, data, offset) {
      if (typeof value === "number" || typeof value === "boolean") {
        data[offset] = value;
      } else if (value.isMatrix3) {
        data[offset] = value.elements[0];
        data[offset + 1] = value.elements[1];
        data[offset + 2] = value.elements[2];
        data[offset + 3] = 0;
        data[offset + 4] = value.elements[3];
        data[offset + 5] = value.elements[4];
        data[offset + 6] = value.elements[5];
        data[offset + 7] = 0;
        data[offset + 8] = value.elements[6];
        data[offset + 9] = value.elements[7];
        data[offset + 10] = value.elements[8];
        data[offset + 11] = 0;
      } else if (ArrayBuffer.isView(value)) {
        data.set(value.subarray(0, data.length - offset), offset);
      } else {
        value.toArray(data, offset);
      }
    }
    function hasUniformChanged(uniform, index, indexArray, cache) {
      const value = uniform.value;
      const indexString = index + "_" + indexArray;
      if (Array.isArray(value)) {
        if (cache[indexString] === void 0) cache[indexString] = [];
        const cachedArray = cache[indexString];
        let changed = false;
        for (let k = 0; k < value.length; k++) {
          if (hasValueChanged(value[k], cachedArray, k) === true) changed = true;
        }
        return changed;
      }
      return hasValueChanged(value, cache, indexString);
    }
    function hasValueChanged(value, cache, key) {
      if (cache[key] === void 0) {
        if (typeof value === "number" || typeof value === "boolean") {
          cache[key] = value;
        } else if (ArrayBuffer.isView(value)) {
          cache[key] = value.slice();
        } else {
          cache[key] = value.clone();
        }
        return true;
      } else {
        const cachedObject = cache[key];
        if (typeof value === "number" || typeof value === "boolean") {
          if (cachedObject !== value) {
            cache[key] = value;
            return true;
          }
        } else if (ArrayBuffer.isView(value)) {
          return true;
        } else {
          if (cachedObject.equals(value) === false) {
            cachedObject.copy(value);
            return true;
          }
        }
      }
      return false;
    }
    function prepareUniformsGroup(uniformsGroup) {
      const uniforms = uniformsGroup.uniforms;
      let offset = 0;
      const chunkSize = 16;
      for (let i = 0, l = uniforms.length; i < l; i++) {
        const uniformArray = Array.isArray(uniforms[i]) ? uniforms[i] : [uniforms[i]];
        for (let j = 0, jl = uniformArray.length; j < jl; j++) {
          const uniform = uniformArray[j];
          const values = Array.isArray(uniform.value) ? uniform.value : [uniform.value];
          const isArray = Array.isArray(uniforms[i]) || Array.isArray(uniform.value);
          let start = offset;
          for (let k = 0, kl = values.length; k < kl; k++) {
            const value = values[k];
            const info2 = getUniformSize(value, isArray);
            const chunkOffset2 = offset % chunkSize;
            const chunkPadding = chunkOffset2 % info2.boundary;
            const chunkStart = chunkOffset2 + chunkPadding;
            offset += chunkPadding;
            if (chunkStart !== 0 && chunkSize - chunkStart < info2.storage) {
              offset += chunkSize - chunkStart;
            }
            if (k === 0) start = offset;
            offset += info2.storage;
          }
          const ArrayType = uniform.type === "int" ? Int32Array : uniform.type === "uint" ? Uint32Array : Float32Array;
          uniform.__data = new ArrayType((offset - start) / Float32Array.BYTES_PER_ELEMENT);
          uniform.__offset = start;
        }
      }
      const chunkOffset = offset % chunkSize;
      if (chunkOffset > 0) offset += chunkSize - chunkOffset;
      uniformsGroup.__size = offset;
      uniformsGroup.__cache = {};
      return this;
    }
    function getUniformSize(value, isArrayElement) {
      const info2 = {
        boundary: 0,
        // bytes
        storage: 0
        // bytes
      };
      if (typeof value === "number" || typeof value === "boolean") {
        info2.boundary = 4;
        info2.storage = 4;
      } else if (value.isVector2) {
        info2.boundary = 8;
        info2.storage = 8;
      } else if (value.isVector3 || value.isColor) {
        info2.boundary = 16;
        info2.storage = 12;
      } else if (value.isVector4) {
        info2.boundary = 16;
        info2.storage = 16;
      } else if (value.isMatrix3) {
        info2.boundary = 16;
        info2.storage = 48;
      } else if (value.isMatrix4) {
        info2.boundary = 16;
        info2.storage = 64;
      } else if (value.isTexture) {
        warn("WebGLRenderer: Texture samplers can not be part of an uniforms group.");
      } else if (ArrayBuffer.isView(value)) {
        info2.boundary = 16;
        info2.storage = value.byteLength;
      } else {
        warn("WebGLRenderer: Unsupported uniform value type.", value);
      }
      if (isArrayElement === true) {
        info2.boundary = 16;
        info2.storage = Math.ceil(info2.storage / 16) * 16;
      }
      return info2;
    }
    function onUniformsGroupsDispose(event) {
      const uniformsGroup = event.target;
      uniformsGroup.removeEventListener("dispose", onUniformsGroupsDispose);
      gl.deleteBuffer(buffers[uniformsGroup.id]);
      delete buffers[uniformsGroup.id];
      delete updateList[uniformsGroup.id];
    }
    function dispose() {
      for (const id in buffers) {
        gl.deleteBuffer(buffers[id]);
      }
      buffers = {};
      updateList = {};
    }
    return {
      bind,
      update,
      dispose
    };
  };
  let DATA = new Uint16Array([
    12469,
    15057,
    12620,
    14925,
    13266,
    14620,
    13807,
    14376,
    14323,
    13990,
    14545,
    13625,
    14713,
    13328,
    14840,
    12882,
    14931,
    12528,
    14996,
    12233,
    15039,
    11829,
    15066,
    11525,
    15080,
    11295,
    15085,
    10976,
    15082,
    10705,
    15073,
    10495,
    13880,
    14564,
    13898,
    14542,
    13977,
    14430,
    14158,
    14124,
    14393,
    13732,
    14556,
    13410,
    14702,
    12996,
    14814,
    12596,
    14891,
    12291,
    14937,
    11834,
    14957,
    11489,
    14958,
    11194,
    14943,
    10803,
    14921,
    10506,
    14893,
    10278,
    14858,
    9960,
    14484,
    14039,
    14487,
    14025,
    14499,
    13941,
    14524,
    13740,
    14574,
    13468,
    14654,
    13106,
    14743,
    12678,
    14818,
    12344,
    14867,
    11893,
    14889,
    11509,
    14893,
    11180,
    14881,
    10751,
    14852,
    10428,
    14812,
    10128,
    14765,
    9754,
    14712,
    9466,
    14764,
    13480,
    14764,
    13475,
    14766,
    13440,
    14766,
    13347,
    14769,
    13070,
    14786,
    12713,
    14816,
    12387,
    14844,
    11957,
    14860,
    11549,
    14868,
    11215,
    14855,
    10751,
    14825,
    10403,
    14782,
    10044,
    14729,
    9651,
    14666,
    9352,
    14599,
    9029,
    14967,
    12835,
    14966,
    12831,
    14963,
    12804,
    14954,
    12723,
    14936,
    12564,
    14917,
    12347,
    14900,
    11958,
    14886,
    11569,
    14878,
    11247,
    14859,
    10765,
    14828,
    10401,
    14784,
    10011,
    14727,
    9600,
    14660,
    9289,
    14586,
    8893,
    14508,
    8533,
    15111,
    12234,
    15110,
    12234,
    15104,
    12216,
    15092,
    12156,
    15067,
    12010,
    15028,
    11776,
    14981,
    11500,
    14942,
    11205,
    14902,
    10752,
    14861,
    10393,
    14812,
    9991,
    14752,
    9570,
    14682,
    9252,
    14603,
    8808,
    14519,
    8445,
    14431,
    8145,
    15209,
    11449,
    15208,
    11451,
    15202,
    11451,
    15190,
    11438,
    15163,
    11384,
    15117,
    11274,
    15055,
    10979,
    14994,
    10648,
    14932,
    10343,
    14871,
    9936,
    14803,
    9532,
    14729,
    9218,
    14645,
    8742,
    14556,
    8381,
    14461,
    8020,
    14365,
    7603,
    15273,
    10603,
    15272,
    10607,
    15267,
    10619,
    15256,
    10631,
    15231,
    10614,
    15182,
    10535,
    15118,
    10389,
    15042,
    10167,
    14963,
    9787,
    14883,
    9447,
    14800,
    9115,
    14710,
    8665,
    14615,
    8318,
    14514,
    7911,
    14411,
    7507,
    14279,
    7198,
    15314,
    9675,
    15313,
    9683,
    15309,
    9712,
    15298,
    9759,
    15277,
    9797,
    15229,
    9773,
    15166,
    9668,
    15084,
    9487,
    14995,
    9274,
    14898,
    8910,
    14800,
    8539,
    14697,
    8234,
    14590,
    7790,
    14479,
    7409,
    14367,
    7067,
    14178,
    6621,
    15337,
    8619,
    15337,
    8631,
    15333,
    8677,
    15325,
    8769,
    15305,
    8871,
    15264,
    8940,
    15202,
    8909,
    15119,
    8775,
    15022,
    8565,
    14916,
    8328,
    14804,
    8009,
    14688,
    7614,
    14569,
    7287,
    14448,
    6888,
    14321,
    6483,
    14088,
    6171,
    15350,
    7402,
    15350,
    7419,
    15347,
    7480,
    15340,
    7613,
    15322,
    7804,
    15287,
    7973,
    15229,
    8057,
    15148,
    8012,
    15046,
    7846,
    14933,
    7611,
    14810,
    7357,
    14682,
    7069,
    14552,
    6656,
    14421,
    6316,
    14251,
    5948,
    14007,
    5528,
    15356,
    5942,
    15356,
    5977,
    15353,
    6119,
    15348,
    6294,
    15332,
    6551,
    15302,
    6824,
    15249,
    7044,
    15171,
    7122,
    15070,
    7050,
    14949,
    6861,
    14818,
    6611,
    14679,
    6349,
    14538,
    6067,
    14398,
    5651,
    14189,
    5311,
    13935,
    4958,
    15359,
    4123,
    15359,
    4153,
    15356,
    4296,
    15353,
    4646,
    15338,
    5160,
    15311,
    5508,
    15263,
    5829,
    15188,
    6042,
    15088,
    6094,
    14966,
    6001,
    14826,
    5796,
    14678,
    5543,
    14527,
    5287,
    14377,
    4985,
    14133,
    4586,
    13869,
    4257,
    15360,
    1563,
    15360,
    1642,
    15358,
    2076,
    15354,
    2636,
    15341,
    3350,
    15317,
    4019,
    15273,
    4429,
    15203,
    4732,
    15105,
    4911,
    14981,
    4932,
    14836,
    4818,
    14679,
    4621,
    14517,
    4386,
    14359,
    4156,
    14083,
    3795,
    13808,
    3437,
    15360,
    122,
    15360,
    137,
    15358,
    285,
    15355,
    636,
    15344,
    1274,
    15322,
    2177,
    15281,
    2765,
    15215,
    3223,
    15120,
    3451,
    14995,
    3569,
    14846,
    3567,
    14681,
    3466,
    14511,
    3305,
    14344,
    3121,
    14037,
    2800,
    13753,
    2467,
    15360,
    0,
    15360,
    1,
    15359,
    21,
    15355,
    89,
    15346,
    253,
    15325,
    479,
    15287,
    796,
    15225,
    1148,
    15133,
    1492,
    15008,
    1749,
    14856,
    1882,
    14685,
    1886,
    14506,
    1783,
    14324,
    1608,
    13996,
    1398,
    13702,
    1183
  ]);
  let lut = null;
  let getDFGLUT = function getDFGLUT() {
    if (lut === null) {
      lut = new DataTexture(DATA, 16, 16, RGFormat, HalfFloatType);
      lut.name = "DFG_LUT";
      lut.minFilter = LinearFilter;
      lut.magFilter = LinearFilter;
      lut.wrapS = ClampToEdgeWrapping;
      lut.wrapT = ClampToEdgeWrapping;
      lut.generateMipmaps = false;
      lut.needsUpdate = true;
    }
    return lut;
  };
