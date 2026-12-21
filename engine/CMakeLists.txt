# The engine outside macOS: the portable setup/pipeline sources plus the
# Vulkan backend, on Linux and Windows (native MinGW/MSVC or cross-compiled
# MinGW-w64). The macOS application continues to use build.sh/Xcode and
# nothing here is read by them.
#
# Dependencies (all pinned, all fetched into the gitignored build/deps by
# engine/setup-deps.sh, none downloaded by CMake itself):
#   SPEKTRALAB_VULKAN_HEADERS   Khronos Vulkan-Headers include dir (default:
#                               build/deps/Vulkan-Headers/include, else the
#                               system's / $VULKAN_SDK's)
#   SPEKTRALAB_LIBRAW_SOURCE    LibRaw 0.22.2 source tree (RAW decode)
# The Vulkan loader is never linked: engine/third_party/volk opens it at run
# time. glslangValidator compiles the kernels to SPIR-V at build time.
# macOS normally builds the engine with build.sh/Xcode (Metal). For parity
# work only, SPEKTRALAB_VULKAN_ON_APPLE=ON builds the Vulkan backend on macOS
# through MoltenVK: every source then takes the portable (non-Apple) path,
# selected by SPK_VULKAN_BACKEND, so the Mac can grade Vulkan against Metal on
# identical input. Off Apple nothing changes.
option(SPEKTRALAB_VULKAN_ON_APPLE "Build the Vulkan backend on macOS (MoltenVK), for parity tests" OFF)
option(SPEKTRALAB_EXPERIMENTAL_5219 "Build the independent 5219 research experiment" OFF)
option(SPEKTRALAB_EXPERIMENTAL_CPU_PRINT_LUT65 "Build the opt-in CPU 65-cubic print approximation" OFF)
if(SPEKTRALAB_EXPERIMENTAL_CPU_PRINT_LUT65)
    add_compile_definitions(SPK_EXPERIMENTAL_CPU_PRINT_LUT65=1)
endif()
if(SPEKTRALAB_EXPERIMENTAL_5219)
    add_compile_definitions(SPK_EXPERIMENTAL_5219=1)
endif()
if(NOT APPLE OR SPEKTRALAB_VULKAN_ON_APPLE)
    set(SPEKTRALAB_PORTABLE_BACKEND ON)
    add_compile_definitions(SPK_VULKAN_BACKEND=1)
else()
    set(SPEKTRALAB_PORTABLE_BACKEND OFF)
endif()

add_library(spektralab_core STATIC
    src/core/blob.cpp
    src/core/cam16.cpp
    src/core/colour.cpp
    src/core/curves.cpp
    src/core/digital_intermediate.cpp
    src/core/hanatos.cpp
    src/core/json.cpp
    src/core/diffusion_psf.cpp
    src/core/hdr_curves.cpp
    src/core/minilab.cpp
    src/core/negative_hue.cpp
    src/core/scan_hdr.cpp
    src/core/latitude_fit.cpp
    src/core/numeric.cpp
    src/core/params.cpp
    src/core/print_lut.cpp
    src/core/printing.cpp
    src/core/profile.cpp
    src/core/setup_cache.cpp
    src/core/spectral.cpp
)
target_compile_features(spektralab_core PUBLIC cxx_std_20)
target_include_directories(spektralab_core PUBLIC
    $<BUILD_INTERFACE:${CMAKE_CURRENT_SOURCE_DIR}/src/core>
)
set_target_properties(spektralab_core PROPERTIES POSITION_INDEPENDENT_CODE ON)

set(SPEKTRALAB_REPO_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/.." CACHE INTERNAL "")
set(SPEKTRALAB_DEPS_DIR "${SPEKTRALAB_REPO_ROOT}/build/deps" CACHE PATH
    "Directory engine/setup-deps.sh fetched the pinned dependencies into")

# These translation units are platform-neutral, but linking them into a
# runnable engine still requires an implementation of gpu::Gpu.
add_library(spektralab_pipeline OBJECT
    src/pipeline/blur.cpp
    src/pipeline/engine.cpp
    src/pipeline/pipeline.cpp
    src/pipeline/scene_latitude.cpp
)
set_target_properties(spektralab_pipeline PROPERTIES POSITION_INDEPENDENT_CODE ON)
if(NOT SPEKTRALAB_PORTABLE_BACKEND)
    target_sources(spektralab_pipeline PRIVATE
        src/pipeline/contrast_mask.cpp src/pipeline/overscan.cpp)
else()
    target_sources(spektralab_pipeline PRIVATE src/pipeline/windows_unported.cpp src/pipeline/view_process.cpp
        src/pipeline/overscan.cpp src/pipeline/imprint_raster.cpp
        src/pipeline/edge_raster.cpp src/pipeline/lens.cpp src/pipeline/scene_layers.cpp
        src/pipeline/contrast_mask.cpp src/pipeline/disk_checkpoint.cpp)
    include(cmake/ImprintFonts.cmake)
endif()
target_link_libraries(spektralab_pipeline PRIVATE spektralab_core)
target_include_directories(spektralab_pipeline PRIVATE
    "${CMAKE_CURRENT_SOURCE_DIR}/include"
    "${CMAKE_CURRENT_SOURCE_DIR}/src"
)

if(BUILD_TESTING)
    if(WIN32)
        # Exercise resource opens without a Vulkan device (also under Wine).
        add_executable(spk_resource_paths tests/resource_paths.cpp)
        target_link_libraries(spk_resource_paths PRIVATE spektralab_core)
        add_test(NAME spk_resource_paths COMMAND spk_resource_paths
            "${CMAKE_CURRENT_SOURCE_DIR}/resources"
            "${CMAKE_CURRENT_BINARY_DIR}/resource-path-tests")
    endif()

    add_executable(spk_dump_json tests/dump_json.cpp)
    target_link_libraries(spk_dump_json PRIVATE spektralab_core)
    add_test(NAME spk_core_schema
        COMMAND spk_dump_json "${CMAKE_CURRENT_SOURCE_DIR}/resources")

    add_executable(spk_dump_setup tests/dump_setup.cpp)
    target_link_libraries(spk_dump_setup PRIVATE spektralab_core)
    target_include_directories(spk_dump_setup PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/tests")
    add_test(NAME spk_core_setup
        COMMAND spk_dump_setup "${CMAKE_CURRENT_SOURCE_DIR}/resources"
                "${CMAKE_CURRENT_BINARY_DIR}/setup.dat"
                "${CMAKE_CURRENT_BINARY_DIR}/setup.idx")
endif()

if(SPEKTRALAB_PORTABLE_BACKEND)
    option(SPEKTRALAB_BUILD_NATIVE_RAW "Build LibRaw decode, the image writer and the RAW tools" OFF)
    option(SPEKTRALAB_BUILD_HOST "Build engine/host: spektralab-host (needs SPEKTRALAB_BUILD_NATIVE_RAW)" OFF)
    option(SPEKTRALAB_BUILD_DESKTOP "Build the minimal native Windows RAW viewer (Windows only)" ON)
    option(SPEKTRALAB_REQUIRE_VULKAN "Fail configuration when the Vulkan toolchain is missing" OFF)
    option(SPEKTRALAB_BUILD_TEST_DLL "Build the C ABI shared library used by parity tests" ${BUILD_TESTING})
    option(SPEKTRALAB_STATIC_RUNTIME "Link libstdc++/libgcc (and winpthread) statically into executables" OFF)

    # Headers: the pinned Khronos tree when setup-deps.sh fetched it, else an
    # installed SDK or the system's. Only headers -- volk loads the loader.
    # build-windows.ps1 and windows_UI/build.ps1 pass the older
    # SPEKTRALAB_VULKAN_INCLUDE_DIR spelling; accept it as an alias.
    if(SPEKTRALAB_VULKAN_INCLUDE_DIR AND NOT SPEKTRALAB_VULKAN_HEADERS)
        set(SPEKTRALAB_VULKAN_HEADERS "${SPEKTRALAB_VULKAN_INCLUDE_DIR}" CACHE PATH
            "Vulkan headers directory" FORCE)
    endif()
    find_path(SPEKTRALAB_VULKAN_HEADERS vulkan/vulkan_core.h
        HINTS "${SPEKTRALAB_DEPS_DIR}/Vulkan-Headers/include" "$ENV{VULKAN_SDK}/Include"
              "$ENV{VULKAN_SDK}/include"
        NO_CMAKE_FIND_ROOT_PATH)
    find_program(SPEKTRALAB_GLSLANG NAMES glslangValidator glslang
        HINTS "$ENV{VULKAN_SDK}/Bin" "$ENV{VULKAN_SDK}/bin")

    if(SPEKTRALAB_VULKAN_HEADERS AND SPEKTRALAB_GLSLANG)
        # volk, compiled once as C, with the platform's loader name built in.
        add_library(spk_volk STATIC third_party/volk/volk.c)
        set_target_properties(spk_volk PROPERTIES POSITION_INDEPENDENT_CODE ON LINKER_LANGUAGE C)
        target_include_directories(spk_volk PUBLIC
            "${CMAKE_CURRENT_SOURCE_DIR}/third_party/volk" "${SPEKTRALAB_VULKAN_HEADERS}")
        if(NOT WIN32)
            target_link_libraries(spk_volk PUBLIC ${CMAKE_DL_LIBS})
        endif()

        set(vulkan_resource_dir "${CMAKE_CURRENT_BINARY_DIR}/resources")
        set(vulkan_shader_dir "${vulkan_resource_dir}/vulkan")
        set(SPEKTRALAB_VULKAN_KERNELS
            spk_math_probe spk_split_probe spk_take_rgb spk_matmul3 spk_stride_sample
            spk_affine3 spk_tc_b spk_lut2d_cubic spk_sep_fir_acc spk_iir_df_acc
            spk_lincomb3 spk_log10_guarded spk_curves
            spk_couplers_correction spk_spectral_epilogue
            spk_print_exposure spk_enlarger_blur_io spk_cam16ucs_compress
            spk_cctf_encode_matrix spk_to_rgba16
            spk_view_grade spk_view_grade_float spk_view_grade_di spk_view_geometry spk_view_pack spk_view_cam16 spk_view_pair spk_view_local_masks spk_view_film_mix spk_view_detail
              spk_view_grain_chroma spk_view_instant_paper spk_view_cast spk_view_creative_lut
            spk_grain_layers spk_grain_layer_one spk_grain_simple
            spk_lognormal_field spk_rng_probe spk_mul spk_glare_add
            spk_reduce_max spk_boost spk_highlight_headroom spk_bw_correct spk_edr spk_cctf_decode
            spk_zoom_bilinear_mirror spk_geometry_resample_df
            spk_lut3d_trilinear spk_di_normalise spk_di_encode spk_scene_latitude
            spk_overscan_canvas spk_overscan_add_mask spk_overscan_film_present spk_overscan_light
            CACHE INTERNAL "")
        if(SPEKTRALAB_EXPERIMENTAL_5219)
            list(APPEND SPEKTRALAB_VULKAN_KERNELS spk_divere_invert)
        else()
            file(REMOVE "${vulkan_shader_dir}/spk_divere_invert.spv")
        endif()
        list(APPEND SPEKTRALAB_VULKAN_KERNELS
            spk_affine3 spk_boost spk_bw_correct spk_cam16ucs_compress spk_cctf_decode spk_cctf_encode_matrix spk_couplers_correction spk_curves spk_di_encode spk_di_normalise spk_edr spk_edr_weighted spk_enlarger_blur_io spk_geometry_resample_df spk_glare_add spk_grain_film spk_grain_layers spk_grain_layer_one spk_grain_simple spk_highlight_headroom spk_iir_df_acc spk_leak_frame spk_lens_cctf_encode spk_lens_down2 spk_lens_gauss_1d spk_lens_line spk_lens_loca_mix spk_lens_loca_share spk_lens_mix spk_lens_pyr_down spk_lens_pyr_down0 spk_lens_pyr_out spk_lens_pyr_up spk_lens_rows_put spk_lens_splat spk_lens_tca spk_lincomb3 spk_log10_guarded spk_lognormal_field spk_lut2d_cubic spk_lut3d_trilinear spk_mask_epilogue spk_mask_reduce spk_math_probe spk_matmul3 spk_minilab spk_mul spk_negative_hue spk_overscan_add_mask spk_overscan_canvas spk_overscan_film_present spk_overscan_light spk_overscan_picture_weight spk_print_exposure spk_reduce_max spk_rng_probe spk_scan_hdr_expand spk_scene_curve spk_scene_latitude spk_scene_layers spk_sep_fir_acc spk_spectral_epilogue spk_split_probe spk_stride_sample spk_take_rgb spk_tc_b spk_to_rgba16 spk_view_cam16 spk_view_cast spk_view_creative_lut spk_view_detail spk_view_film_mix spk_view_geometry spk_view_grade spk_view_grade_di spk_view_grade_float spk_view_grain_chroma spk_view_instant_paper spk_view_local_masks spk_view_pack spk_view_pair spk_zoom_bilinear_mirror
        )
        list(APPEND SPEKTRALAB_VULKAN_KERNELS spk_watermark)
        list(REMOVE_DUPLICATES SPEKTRALAB_VULKAN_KERNELS)
        set(vulkan_spirv)
        file(GLOB vulkan_includes "${CMAKE_CURRENT_SOURCE_DIR}/src/shaders/vulkan/*.glsl")
        foreach(kernel ${SPEKTRALAB_VULKAN_KERNELS})
            set(shader "${CMAKE_CURRENT_SOURCE_DIR}/src/shaders/vulkan/${kernel}.comp")
            set(spirv "${vulkan_shader_dir}/${kernel}.spv")
            add_custom_command(OUTPUT "${spirv}"
                COMMAND "${CMAKE_COMMAND}" -E make_directory "${vulkan_shader_dir}"
                COMMAND "${SPEKTRALAB_GLSLANG}" -V --target-env vulkan1.0
                        "-I${CMAKE_CURRENT_SOURCE_DIR}/src/shaders/vulkan"
                        -o "${spirv}" "${shader}"
                DEPENDS "${shader}" ${vulkan_includes}
                VERBATIM)
            list(APPEND vulkan_spirv "${spirv}")
        endforeach()
        set(SPEKTRALAB_VULKAN_SPIRV ${vulkan_spirv} CACHE INTERNAL "")
        add_custom_target(spektralab_vulkan_resources
            COMMAND "${CMAKE_COMMAND}" -E copy_directory
                    "${CMAKE_CURRENT_SOURCE_DIR}/resources" "${vulkan_resource_dir}"
            COMMAND "${CMAKE_COMMAND}" -E copy_if_different
                    "${CMAKE_CURRENT_SOURCE_DIR}/resources_product/neutral_print_filters_colour.json" "${vulkan_resource_dir}/neutral_print_filters_colour.json"
            COMMAND "${CMAKE_COMMAND}" -E copy_if_different
                    "${CMAKE_CURRENT_SOURCE_DIR}/resources_product/Upstream-profiles-20261122-NOTICE.md" "${vulkan_resource_dir}/Upstream-profiles-20261122-NOTICE.md"
            # Product profiles overlay only the staged directory. Upstream
            # measurement arrays stay intact; inherited paper EDR additions
            # are documented separately in Profiles-and-LUTs-CHANGELOG.txt.
            COMMAND "${CMAKE_COMMAND}" -E copy_directory
                    "${CMAKE_CURRENT_SOURCE_DIR}/resources_product/profiles" "${vulkan_resource_dir}/profiles"
            COMMAND "${CMAKE_COMMAND}" -E copy_directory
                    "${CMAKE_CURRENT_SOURCE_DIR}/resources_research/profiles" "${vulkan_resource_dir}/profiles"
            # copy_directory overlays without removing retired profile files.
            COMMAND "${CMAKE_COMMAND}" -E rm -f
                    "${vulkan_resource_dir}/profiles/research_ilford_fb_warmtone.json"
                    "${vulkan_resource_dir}/profiles/research_ilford_art_300.json"
            COMMAND "${CMAKE_COMMAND}" -E copy_if_different
                    "${CMAKE_CURRENT_SOURCE_DIR}/resources_research/NOTICE.md" "${vulkan_resource_dir}/Research-materials-NOTICE.md"
            COMMAND "${CMAKE_COMMAND}" -E copy_if_different
                    "${CMAKE_CURRENT_SOURCE_DIR}/resources_research/spatial_response.json" "${vulkan_resource_dir}/Research-spatial-response.json"
            COMMAND "${CMAKE_COMMAND}" -E copy_if_different
                    "${CMAKE_CURRENT_SOURCE_DIR}/resources_product/NOTICE.md" "${vulkan_resource_dir}/Product-profiles-NOTICE.md"
            COMMAND "${CMAKE_COMMAND}" -E copy_if_different
                    "${CMAKE_CURRENT_SOURCE_DIR}/resources_product/fonts/LICENSE" "${vulkan_resource_dir}/Imprint-fonts-LICENSE.txt"
            COMMAND "${CMAKE_COMMAND}" -E copy_if_different
                    "${CMAKE_CURRENT_SOURCE_DIR}/resources_product/fonts/DejaVu-LICENSE" "${vulkan_resource_dir}/Imprint-mono-font-DejaVu-LICENSE.txt"
            COMMAND "${CMAKE_COMMAND}" -E copy_if_different
                    "${CMAKE_CURRENT_SOURCE_DIR}/third_party/stb/LICENSE" "${vulkan_resource_dir}/stb-LICENSE.txt"
            COMMAND "${CMAKE_COMMAND}" -E copy_if_different
                    "${CMAKE_CURRENT_SOURCE_DIR}/resources_product/paper_grades.json" "${vulkan_resource_dir}/paper_grades.json"
            COMMAND "${CMAKE_COMMAND}" -E copy_if_different
                    "${CMAKE_CURRENT_SOURCE_DIR}/resources_product/neutral_print_filters.json" "${vulkan_resource_dir}/product-neutral-print-filters.json"
            COMMAND "${CMAKE_COMMAND}" -E copy_directory
                    "${CMAKE_CURRENT_SOURCE_DIR}/../modern_UI/Spektrafilm/Spektrafilm/Resources/DI" "${vulkan_resource_dir}/DI"
            DEPENDS ${vulkan_spirv}
            VERBATIM)

        find_program(SPK_NODE_EXECUTABLE node REQUIRED)
        file(GLOB cpu64_shader_sources CONFIGURE_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/src/shaders/vulkan/*.comp" "${CMAKE_CURRENT_SOURCE_DIR}/src/shaders/vulkan/*.glsl")
        set(cpu64_generated "${CMAKE_CURRENT_BINARY_DIR}/cpu64/cpu64_kernels.hpp")
        add_custom_command(OUTPUT "${cpu64_generated}"
            COMMAND "${SPK_NODE_EXECUTABLE}" "${CMAKE_CURRENT_SOURCE_DIR}/tools/generate_cpu64.mjs"
                    "${CMAKE_CURRENT_SOURCE_DIR}/src/shaders/vulkan" "${cpu64_generated}"
            DEPENDS tools/generate_cpu64.mjs src/shaders/cpu64/lens_pyr_out.glsl ${cpu64_shader_sources} VERBATIM)
        add_library(spektralab_cpu64 OBJECT src/gpu/cpu64_gpu.cpp "${cpu64_generated}")
        target_compile_features(spektralab_cpu64 PUBLIC cxx_std_20)
        target_include_directories(spektralab_cpu64 PRIVATE "${CMAKE_CURRENT_BINARY_DIR}/cpu64")
        set_target_properties(spektralab_cpu64 PROPERTIES POSITION_INDEPENDENT_CODE ON)
        if(MSVC)
            target_compile_options(spektralab_cpu64 PRIVATE /fp:strict)
        else()
            target_compile_options(spektralab_cpu64 PRIVATE -fno-fast-math -ffp-contract=off)
        endif()

        add_library(spektralab_engine STATIC
            $<TARGET_OBJECTS:spektralab_pipeline>
            $<TARGET_OBJECTS:spektralab_cpu64>
            src/gpu/vulkan_gpu.cpp)
        target_compile_features(spektralab_engine PUBLIC cxx_std_20)
        target_include_directories(spektralab_engine PRIVATE
            "${CMAKE_CURRENT_SOURCE_DIR}/include"
            "${CMAKE_CURRENT_SOURCE_DIR}/src")
        target_link_libraries(spektralab_engine PUBLIC spektralab_core spk_volk)
        if(NOT WIN32)
            find_package(Threads REQUIRED)
            target_link_libraries(spektralab_engine PUBLIC Threads::Threads)
        endif()
        add_dependencies(spektralab_engine spektralab_vulkan_resources)

        if(SPEKTRALAB_BUILD_NATIVE_RAW)
            include(cmake/LibRaw.cmake)
            add_library(spk_image_io STATIC src/io/raw_decoder.cpp src/io/raw_headroom.cpp src/io/image_writer.cpp)
            target_compile_features(spk_image_io PUBLIC cxx_std_20)
            target_include_directories(spk_image_io PUBLIC "${CMAKE_CURRENT_SOURCE_DIR}/src")
            target_link_libraries(spk_image_io PRIVATE spk_libraw)
            if(WIN32)
                # Win32-only RAW-to-TIFF tool; engine/host is the portable host.
                add_executable(spk_raw_render tools/raw_render.cpp)
                target_include_directories(spk_raw_render PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/include")
                target_link_libraries(spk_raw_render PRIVATE spk_image_io spektralab_engine)
                if(MINGW)
                    target_link_options(spk_raw_render PRIVATE -municode)
                endif()
            endif()
            if(SPEKTRALAB_BUILD_HOST)
                add_subdirectory(host)
            endif()
            if(WIN32 AND SPEKTRALAB_BUILD_DESKTOP)
                add_library(spk_desktop_host STATIC src/desktop/preview_host.cpp)
                target_compile_features(spk_desktop_host PUBLIC cxx_std_20)
                target_include_directories(spk_desktop_host PUBLIC
                    "${CMAKE_CURRENT_SOURCE_DIR}/src" "${CMAKE_CURRENT_SOURCE_DIR}/include")
                target_link_libraries(spk_desktop_host PUBLIC spk_image_io spektralab_engine)
                add_executable(SpektraLab WIN32 tools/windows_preview.cpp)
                target_link_libraries(SpektraLab PRIVATE spk_desktop_host comctl32 comdlg32 shell32 gdi32 user32)
                if(MINGW)
                    # MinGW defaults to WINVER 0x0601, which hides the DPI APIs this
                    # host calls (GetDpiForWindow, SetProcessDpiAwarenessContext).
                    target_compile_definitions(SpektraLab PRIVATE WINVER=0x0A00 _WIN32_WINNT=0x0A00)
                endif()
                file(MAKE_DIRECTORY "${CMAKE_CURRENT_BINARY_DIR}/licenses")
                foreach(notice LICENSE SPEKTRAFILM_LICENSE.txt)
                    configure_file("${CMAKE_CURRENT_SOURCE_DIR}/../license/${notice}" "licenses/${notice}" COPYONLY)
                endforeach()
                if(MINGW)
                    target_link_options(SpektraLab PRIVATE -municode)
                endif()
                if(BUILD_TESTING)
                    add_executable(spk_desktop_preview_test tests/desktop_preview.cpp)
                    target_link_libraries(spk_desktop_preview_test PRIVATE spk_desktop_host)
                    add_test(NAME spk_desktop_preview COMMAND spk_desktop_preview_test)
                endif()
            endif()
            if(BUILD_TESTING)
                if(WIN32)
                    # The transactional sRGB TIFF writer is a Win32-handle
                    # implementation; the host has its own portable writers.
                    add_executable(spk_image_writer_test tests/image_writer_test.cpp)
                    target_link_libraries(spk_image_writer_test PRIVATE spk_image_io)
                    add_test(NAME spk_image_writer COMMAND spk_image_writer_test
                        "${CMAKE_CURRENT_SOURCE_DIR}/resources/io/sRGB.icc"
                        "${CMAKE_CURRENT_BINARY_DIR}/writer-test")
                endif()
                add_executable(spk_raw_decoder_errors tests/raw_decoder_errors.cpp)
                target_link_libraries(spk_raw_decoder_errors PRIVATE spk_image_io)
                add_test(NAME spk_raw_decoder_errors COMMAND spk_raw_decoder_errors
                    "${CMAKE_CURRENT_BINARY_DIR}/raw-errors")
                add_executable(spk_raw_metadata_link tests/raw_metadata_link.cpp)
                add_executable(spk_raw_camera tests/raw_camera.cpp)
                target_link_libraries(spk_raw_camera PRIVATE spk_libraw)
                add_test(NAME spk_raw_camera COMMAND spk_raw_camera)
                add_executable(spk_raw_camera_profile tests/raw_camera_profile.cpp)
                target_include_directories(spk_raw_camera_profile PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/src")
                target_link_libraries(spk_raw_camera_profile PRIVATE spk_libraw)
                add_test(NAME spk_raw_camera_profile COMMAND spk_raw_camera_profile)
                add_executable(spk_raw_canon_colordata tests/raw_canon_colordata.cpp)
                target_link_libraries(spk_raw_canon_colordata PRIVATE spk_libraw)
                add_test(NAME spk_raw_canon_colordata COMMAND spk_raw_canon_colordata)
                add_executable(spk_raw_active_area tests/raw_active_area.cpp)
                target_include_directories(spk_raw_active_area PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/src")
                target_link_libraries(spk_raw_active_area PRIVATE spk_libraw)
                add_test(NAME spk_raw_active_area COMMAND spk_raw_active_area)
                target_link_libraries(spk_raw_metadata_link PRIVATE spk_libraw)
                add_test(NAME spk_raw_metadata_link COMMAND spk_raw_metadata_link)
                add_executable(spk_raw_headroom tests/raw_headroom.cpp)
                target_link_libraries(spk_raw_headroom PRIVATE spk_image_io)
                add_test(NAME spk_raw_headroom COMMAND spk_raw_headroom)
                add_executable(spk_raw_threads tests/raw_threads.cpp)
                target_link_libraries(spk_raw_threads PRIVATE spk_image_io spk_libraw)
                add_test(NAME spk_raw_threads COMMAND spk_raw_threads)
            endif()
        endif()

        if(SPEKTRALAB_BUILD_TEST_DLL)
            # Compile the same pipeline/core as the static engine. Export only
            # the public C boundary; callers never free DLL allocations themselves.
            set(shared_sources $<TARGET_OBJECTS:spektralab_pipeline> $<TARGET_OBJECTS:spektralab_cpu64> src/gpu/vulkan_gpu.cpp)
            if(WIN32)
                list(APPEND shared_sources windows_exports.def)
            endif()
            add_library(spektralab_engine_shared SHARED ${shared_sources})
            set_target_properties(spektralab_engine_shared PROPERTIES
                OUTPUT_NAME spektrafilm_engine PREFIX "")
            target_compile_features(spektralab_engine_shared PUBLIC cxx_std_20)
            target_include_directories(spektralab_engine_shared PRIVATE
                "${CMAKE_CURRENT_SOURCE_DIR}/include"
                "${CMAKE_CURRENT_SOURCE_DIR}/src")
            target_link_libraries(spektralab_engine_shared PRIVATE spektralab_core spk_volk)
            if(NOT WIN32)
                target_link_libraries(spektralab_engine_shared PRIVATE Threads::Threads)
            endif()
            add_dependencies(spektralab_engine_shared spektralab_vulkan_resources)
        endif()

        if(BUILD_TESTING)
            add_executable(spk_cpu64_precision tests/cpu64_precision.cpp $<TARGET_OBJECTS:spektralab_cpu64>)
            target_include_directories(spk_cpu64_precision PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/src")
            target_compile_features(spk_cpu64_precision PRIVATE cxx_std_20)
            target_link_libraries(spk_cpu64_precision PRIVATE spektralab_core)
            add_test(NAME spk_cpu64_precision COMMAND spk_cpu64_precision)
            add_executable(spk_cpu64_workers tests/cpu64_workers.cpp)
            target_include_directories(spk_cpu64_workers PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/src")
            target_compile_features(spk_cpu64_workers PRIVATE cxx_std_20)
            add_test(NAME spk_cpu64_workers COMMAND spk_cpu64_workers)
            # Explicit experiment, not a product switch or a routine test gate.
            add_executable(spk_cpu_print_lut65 EXCLUDE_FROM_ALL tests/cpu_print_lut65.cpp)
            target_compile_features(spk_cpu_print_lut65 PRIVATE cxx_std_20)
            target_include_directories(spk_cpu_print_lut65 PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/src")
            target_link_libraries(spk_cpu_print_lut65 PRIVATE spektralab_engine)
            add_executable(spk_cpu_print_lut65_unit tests/cpu_print_lut65_unit.cpp)
            target_compile_features(spk_cpu_print_lut65_unit PRIVATE cxx_std_20)
            target_include_directories(spk_cpu_print_lut65_unit PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/src")
            add_test(NAME spk_cpu_print_lut65_unit COMMAND spk_cpu_print_lut65_unit)
            if(WIN32)
                # Opt-in large synthetic export fixture; never constrain the
                # app/user's process or run a 24 MP render in a small unit gate.
                add_executable(spk_cpu64_memory_limit tests/cpu64_memory_limit.cpp)
                target_compile_features(spk_cpu64_memory_limit PRIVATE cxx_std_17)
                target_link_libraries(spk_cpu64_memory_limit PRIVATE psapi)
                if(MINGW)
                    target_link_options(spk_cpu64_memory_limit PRIVATE -municode -static)
                endif()
            endif()
            add_executable(spk_vulkan_smoke tests/gpu_vulkan_smoke.cpp)
            target_include_directories(spk_vulkan_smoke PRIVATE
                "${CMAKE_CURRENT_SOURCE_DIR}/include"
                "${CMAKE_CURRENT_SOURCE_DIR}/src")
            target_link_libraries(spk_vulkan_smoke PRIVATE spektralab_engine)
            add_dependencies(spk_vulkan_smoke spektralab_vulkan_resources)
            add_test(NAME spk_vulkan_smoke
                COMMAND spk_vulkan_smoke "${vulkan_resource_dir}")

            foreach(probe grain grain_finish pointwise spectral resample transfer device_lost geometry lut_di view decorations no_film bw research_materials instant_paper scene_latitude overscan pair memory paper_morph)
                add_executable(spk_vulkan_${probe} tests/gpu_vulkan_${probe}.cpp)
                target_include_directories(spk_vulkan_${probe} PRIVATE
                    "${CMAKE_CURRENT_SOURCE_DIR}/include"
                    "${CMAKE_CURRENT_SOURCE_DIR}/src")
                target_link_libraries(spk_vulkan_${probe} PRIVATE spektralab_engine)
                add_dependencies(spk_vulkan_${probe} spektralab_vulkan_resources)
                add_test(NAME spk_vulkan_${probe}
                    COMMAND spk_vulkan_${probe} "${vulkan_resource_dir}")
            endforeach()
            add_test(NAME spk_cpu_paper_morph COMMAND spk_vulkan_paper_morph "${vulkan_resource_dir}" --cpu)
            # The device-loss probe needs Vulkan even if the parent editor was
            # explicitly launched in CPU64 mode; software Vulkan is valid too.
            set_tests_properties(spk_vulkan_device_lost PROPERTIES
                ENVIRONMENT "SPEKTRAFILM_NATIVE_CPU64=0")
            add_executable(spk_vulkan_memory_types tests/gpu_vulkan_memory_types.cpp)
            target_include_directories(spk_vulkan_memory_types PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/src")
            target_link_libraries(spk_vulkan_memory_types PRIVATE spk_volk)
            if(MINGW AND SPEKTRALAB_STATIC_RUNTIME)
                target_link_options(spk_vulkan_memory_types PRIVATE -static)
            endif()
            add_test(NAME spk_vulkan_memory_types COMMAND spk_vulkan_memory_types)

            add_executable(spk_imprint_raster tests/imprint_raster.cpp)
            target_include_directories(spk_imprint_raster PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/src")
            target_link_libraries(spk_imprint_raster PRIVATE spektralab_engine)
            add_test(NAME spk_imprint_raster COMMAND spk_imprint_raster)

            add_test(NAME spk_vulkan_scene_latitude_api
                COMMAND spk_vulkan_scene_latitude "${vulkan_resource_dir}" --api)

            add_executable(spk_vulkan_math_gate tests/gpu_vulkan_math_gate.cpp)
            target_include_directories(spk_vulkan_math_gate PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/src")
            target_link_libraries(spk_vulkan_math_gate PRIVATE spektralab_engine)
            set(gate_root "${CMAKE_CURRENT_BINARY_DIR}/math-gate")
            set(gate_fixtures)
            foreach(kind unfused mixed broken missing)
                set(dir "${gate_root}/${kind}")
                set(mixed 0)
                if(kind STREQUAL "mixed")
                    set(mixed 1)
                endif()
                add_custom_command(OUTPUT "${dir}/spk_math_probe.spv"
                    COMMAND "${CMAKE_COMMAND}" -E make_directory "${dir}"
                    COMMAND "${SPEKTRALAB_GLSLANG}" -V --target-env vulkan1.0 -DPAIR=0 -DMIXED=${mixed}
                        -o "${dir}/spk_math_probe.spv" "${CMAKE_CURRENT_SOURCE_DIR}/tests/math_gate_fault.comp"
                    DEPENDS tests/math_gate_fault.comp VERBATIM)
                list(APPEND gate_fixtures "${dir}/spk_math_probe.spv")
                if(kind STREQUAL "broken")
                    add_custom_command(OUTPUT "${dir}/spk_split_probe.spv"
                        COMMAND "${SPEKTRALAB_GLSLANG}" -V --target-env vulkan1.0 -DPAIR=1 -DMIXED=0
                            -o "${dir}/spk_split_probe.spv" "${CMAKE_CURRENT_SOURCE_DIR}/tests/math_gate_fault.comp"
                        DEPENDS "${dir}/spk_math_probe.spv" tests/math_gate_fault.comp VERBATIM)
                    list(APPEND gate_fixtures "${dir}/spk_split_probe.spv")
                elseif(NOT kind STREQUAL "missing")
                    add_custom_command(OUTPUT "${dir}/spk_split_probe.spv"
                        COMMAND "${CMAKE_COMMAND}" -E copy "${vulkan_shader_dir}/spk_split_probe.spv" "${dir}/spk_split_probe.spv"
                        DEPENDS "${dir}/spk_math_probe.spv" "${vulkan_shader_dir}/spk_split_probe.spv" VERBATIM)
                    list(APPEND gate_fixtures "${dir}/spk_split_probe.spv")
                endif()
            endforeach()
            add_custom_target(spk_math_gate_fixtures DEPENDS ${gate_fixtures})
            add_dependencies(spk_vulkan_math_gate spk_math_gate_fixtures)
            foreach(kind unfused mixed broken missing)
                if(kind STREQUAL "broken" OR kind STREQUAL "missing")
                    set(expect fail)
                    set(message "split-product probe")
                else()
                    set(expect pass)
                    set(message "split product")
                endif()
                add_test(NAME spk_math_gate_${kind} COMMAND spk_vulkan_math_gate "${gate_root}/${kind}" ${expect} "${message}")
                set_tests_properties(spk_math_gate_${kind} PROPERTIES ENVIRONMENT "SPEKTRAFILM_VULKAN_FORCE_SPLIT=0;SPEKTRAFILM_VULKAN_STRICT_FMA=0")
            endforeach()
            add_test(NAME spk_math_gate_strict COMMAND spk_vulkan_math_gate "${gate_root}/unfused" fail "STRICT_FMA=1")
            set_tests_properties(spk_math_gate_strict PROPERTIES ENVIRONMENT "SPEKTRAFILM_VULKAN_FORCE_SPLIT=1;SPEKTRAFILM_VULKAN_STRICT_FMA=1")
            add_test(NAME spk_math_gate_forced COMMAND spk_vulkan_math_gate "${vulkan_shader_dir}" pass "forced split")
            set_tests_properties(spk_math_gate_forced PROPERTIES ENVIRONMENT "SPEKTRAFILM_VULKAN_FORCE_SPLIT=1;SPEKTRAFILM_VULKAN_STRICT_FMA=0")

            if(SPEKTRALAB_BUILD_TEST_DLL)
                add_executable(spk_windows_feature_boundaries tests/windows_feature_boundaries.cpp)
                target_compile_features(spk_windows_feature_boundaries PRIVATE cxx_std_20)
                target_include_directories(spk_windows_feature_boundaries PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/include")
                target_link_libraries(spk_windows_feature_boundaries PRIVATE spektralab_engine_shared)
                add_test(NAME spk_windows_feature_boundaries
                    COMMAND spk_windows_feature_boundaries "${vulkan_resource_dir}")

                add_executable(spk_render_fixture tests/render_fixture.cpp)
                add_executable(spk_divere_5219 tests/divere_5219.cpp)
                target_compile_features(spk_divere_5219 PRIVATE cxx_std_20)
                target_include_directories(spk_divere_5219 PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/include")
                target_link_libraries(spk_divere_5219 PRIVATE spektralab_engine_shared spektralab_core)
                if(SPEKTRALAB_EXPERIMENTAL_5219)
                    add_test(NAME spk_divere_5219 COMMAND spk_divere_5219 "${vulkan_resource_dir}")
                endif()
                target_compile_features(spk_render_fixture PRIVATE cxx_std_20)
                target_include_directories(spk_render_fixture PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/include")
                target_link_libraries(spk_render_fixture PRIVATE spektralab_engine_shared)
                file(MAKE_DIRECTORY "${CMAKE_CURRENT_BINARY_DIR}/fixtures")
                configure_file(tests/fixtures/windows/abi_probe.f32 fixtures/abi_probe.f32 COPYONLY)
                configure_file(tests/fixtures/windows/abi_probe_params.json fixtures/abi_probe_params.json COPYONLY)
                add_test(NAME spk_windows_c_abi
                    COMMAND spk_render_fixture "${vulkan_resource_dir}"
                        "${CMAKE_CURRENT_BINARY_DIR}/fixtures/abi_probe.f32" 3 2
                        "${CMAKE_CURRENT_BINARY_DIR}/fixtures/abi_probe_params.json"
                        "${CMAKE_CURRENT_BINARY_DIR}/fixtures/abi_probe.rgba16"
                        "${CMAKE_CURRENT_BINARY_DIR}/fixtures/abi_probe_report.json")
            endif()
        endif()
    else()
        if(SPEKTRALAB_REQUIRE_VULKAN)
            message(FATAL_ERROR "Vulkan headers (engine/setup-deps.sh) and glslangValidator are required for this build")
        endif()
        message(STATUS "Vulkan headers or glslangValidator missing; building portable core only")
    endif()
endif()
